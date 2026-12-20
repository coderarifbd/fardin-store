import crypto from "crypto";
import Decimal from "decimal.js";
import { fromZonedTime } from "date-fns-tz";
import type {
  AccountType,
  DocStatus,
  TxnCategory,
  TxnDirection,
} from "@/generated/prisma/client";
import {
  ACCOUNT_TYPE_LABELS_BN,
  TXN_CATEGORY_LABELS_BN,
} from "@/lib/account-labels";
import { db } from "@/lib/db";
import { dayRange, DHAKA_TZ, dhakaNow, type DateRange } from "@/lib/dates";
import { add, round2, sub, toDec } from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  AccountTransferInput,
  CreateAccountInput,
  OwnerCapitalInput,
  UpdateAccountInput,
} from "@/lib/validations/account";

export { ACCOUNT_TYPE_LABELS_BN, TXN_CATEGORY_LABELS_BN };

export const TRANSFER_FEE_CATEGORY_NAME = "ব্যাংক/বিকাশ চার্জ";

function parseDhakaDateYmd(ymd: string): Date {
  return fromZonedTime(`${ymd}T12:00:00.000`, DHAKA_TZ);
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

export interface AccountCardSummary {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: string;
  balance: string;
  todayIn: string;
  todayOut: string;
  isActive: boolean;
}

export async function listAccountsWithTodaySummary(): Promise<
  AccountCardSummary[]
> {
  const today = dayRange(dhakaNow());

  const [accounts, todayGroups] = await Promise.all([
    db.account.findMany({
      orderBy: [{ isActive: "desc" }, { type: "asc" }, { name: "asc" }],
    }),
    db.transaction.groupBy({
      by: ["accountId", "direction"],
      where: {
        status: "POSTED",
        date: { gte: today.start, lte: today.end },
      },
      _sum: { amount: true },
    }),
  ]);

  const inMap = new Map<string, Decimal>();
  const outMap = new Map<string, Decimal>();
  for (const g of todayGroups) {
    const sum = round2(g._sum.amount ?? 0);
    if (g.direction === "IN") {
      inMap.set(g.accountId, sum);
    } else {
      outMap.set(g.accountId, sum);
    }
  }

  return accounts.map((acc) => ({
    id: acc.id,
    name: acc.name,
    type: acc.type,
    openingBalance: round2(acc.openingBalance).toFixed(2),
    balance: round2(acc.balance).toFixed(2),
    todayIn: (inMap.get(acc.id) ?? new Decimal(0)).toFixed(2),
    todayOut: (outMap.get(acc.id) ?? new Decimal(0)).toFixed(2),
    isActive: acc.isActive,
  }));
}

export interface TodayCashSummary {
  todayIn: string;
  todayOut: string;
  todayNet: string;
  cashAccountNames: string[];
}

/**
 * Restricted summary for CASHIER: shows ONLY today's Cash IN / OUT / Net.
 * Does NOT expose total account balances or non-Cash accounts.
 */
export async function getTodayCashSummary(): Promise<TodayCashSummary> {
  const today = dayRange(dhakaNow());
  const cashAccounts = await db.account.findMany({
    where: { type: "CASH", isActive: true },
    select: { id: true, name: true },
  });

  if (cashAccounts.length === 0) {
    return {
      todayIn: "0.00",
      todayOut: "0.00",
      todayNet: "0.00",
      cashAccountNames: [],
    };
  }

  const groups = await db.transaction.groupBy({
    by: ["direction"],
    where: {
      accountId: { in: cashAccounts.map((a) => a.id) },
      status: "POSTED",
      date: { gte: today.start, lte: today.end },
    },
    _sum: { amount: true },
  });

  let todayIn = new Decimal(0);
  let todayOut = new Decimal(0);
  for (const g of groups) {
    if (g.direction === "IN") todayIn = round2(g._sum.amount ?? 0);
    if (g.direction === "OUT") todayOut = round2(g._sum.amount ?? 0);
  }

  return {
    todayIn: todayIn.toFixed(2),
    todayOut: todayOut.toFixed(2),
    todayNet: round2(sub(todayIn, todayOut)).toFixed(2),
    cashAccountNames: cashAccounts.map((a) => a.name),
  };
}

export interface AccountLedgerRow {
  id: string;
  date: string;
  category: TxnCategory;
  categoryLabelBn: string;
  direction: TxnDirection;
  status: DocStatus;
  amount: string;
  inAmount: string;
  outAmount: string;
  runningBalance: string;
  partyName: string | null;
  partyHref: string | null;
  refLabel: string | null;
  refHref: string | null;
  note: string | null;
  createdByName: string;
  canCancelPayment: boolean;
}

export interface AccountDetailData {
  id: string;
  name: string;
  type: AccountType;
  openingBalance: string;
  balance: string;
  isActive: boolean;
  rangeOpeningBalance: string;
  rangeTotalIn: string;
  rangeTotalOut: string;
  rangeClosingBalance: string;
  rows: AccountLedgerRow[];
}

export async function getAccountDetail(
  accountId: string,
  range: DateRange,
): Promise<AccountDetailData | null> {
  const account = await db.account.findUnique({ where: { id: accountId } });
  if (!account) return null;

  const [beforeGroups, txns] = await Promise.all([
    db.transaction.groupBy({
      by: ["direction"],
      where: {
        accountId,
        status: "POSTED",
        date: { lt: range.start },
      },
      _sum: { amount: true },
    }),
    db.transaction.findMany({
      where: {
        accountId,
        date: { gte: range.start, lte: range.end },
        NOT: { refType: "PAYMENT_CANCEL" },
      },
      include: {
        createdBy: { select: { name: true } },
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  let beforeIn = new Decimal(0);
  let beforeOut = new Decimal(0);
  for (const g of beforeGroups) {
    if (g.direction === "IN") beforeIn = round2(g._sum.amount ?? 0);
    if (g.direction === "OUT") beforeOut = round2(g._sum.amount ?? 0);
  }
  const rangeOpening = round2(
    sub(add(account.openingBalance, beforeIn), beforeOut),
  );

  // Batch-resolve parties and references
  const customerIds = new Set<string>();
  const supplierIds = new Set<string>();
  const saleIds = new Set<string>();
  const purchaseIds = new Set<string>();
  const saleReturnIds = new Set<string>();
  const purchaseReturnIds = new Set<string>();

  for (const t of txns) {
    if (t.partyType === "CUSTOMER" && t.partyId) customerIds.add(t.partyId);
    if (t.partyType === "SUPPLIER" && t.partyId) supplierIds.add(t.partyId);
    if (t.refId) {
      if (t.refType === "SALE" || t.refType === "SALE_CANCEL") {
        saleIds.add(t.refId);
      } else if (t.refType === "PURCHASE" || t.refType === "PURCHASE_CANCEL") {
        purchaseIds.add(t.refId);
      } else if (t.refType === "SALE_RETURN") {
        saleReturnIds.add(t.refId);
      } else if (t.refType === "PURCHASE_RETURN") {
        purchaseReturnIds.add(t.refId);
      }
    }
  }

  const [customers, suppliers, sales, purchases, saleReturns, purchaseReturns] =
    await Promise.all([
      customerIds.size > 0
        ? db.customer.findMany({
            where: { id: { in: Array.from(customerIds) } },
            select: { id: true, name: true },
          })
        : [],
      supplierIds.size > 0
        ? db.supplier.findMany({
            where: { id: { in: Array.from(supplierIds) } },
            select: { id: true, name: true },
          })
        : [],
      saleIds.size > 0
        ? db.sale.findMany({
            where: { id: { in: Array.from(saleIds) } },
            select: { id: true, invoiceNo: true },
          })
        : [],
      purchaseIds.size > 0
        ? db.purchase.findMany({
            where: { id: { in: Array.from(purchaseIds) } },
            select: { id: true, invoiceNo: true },
          })
        : [],
      saleReturnIds.size > 0
        ? db.saleReturn.findMany({
            where: { id: { in: Array.from(saleReturnIds) } },
            select: {
              id: true,
              saleId: true,
              sale: { select: { invoiceNo: true } },
            },
          })
        : [],
      purchaseReturnIds.size > 0
        ? db.purchaseReturn.findMany({
            where: { id: { in: Array.from(purchaseReturnIds) } },
            select: {
              id: true,
              purchaseId: true,
              purchase: { select: { invoiceNo: true } },
            },
          })
        : [],
    ]);

  const customerMap = new Map(customers.map((c) => [c.id, c.name]));
  const supplierMap = new Map(suppliers.map((s) => [s.id, s.name]));
  const saleMap = new Map(sales.map((s) => [s.id, s.invoiceNo]));
  const purchaseMap = new Map(purchases.map((p) => [p.id, p.invoiceNo]));
  const saleReturnMap = new Map(
    saleReturns.map((r) => [
      r.id,
      { saleId: r.saleId, invoiceNo: r.sale.invoiceNo },
    ]),
  );
  const purchaseReturnMap = new Map(
    purchaseReturns.map((r) => [
      r.id,
      { purchaseId: r.purchaseId, invoiceNo: r.purchase.invoiceNo },
    ]),
  );

  let running = rangeOpening;
  let totalIn = new Decimal(0);
  let totalOut = new Decimal(0);

  const rows: AccountLedgerRow[] = txns.map((t) => {
    const amt = round2(t.amount);
    const isIn = t.direction === "IN";
    if (t.status === "POSTED") {
      if (isIn) {
        totalIn = add(totalIn, amt);
        running = round2(add(running, amt));
      } else {
        totalOut = add(totalOut, amt);
        running = round2(sub(running, amt));
      }
    }

    let partyName: string | null = null;
    let partyHref: string | null = null;
    if (t.partyType === "CUSTOMER" && t.partyId) {
      partyName = customerMap.get(t.partyId) ?? null;
      partyHref = `/customers/${t.partyId}`;
    } else if (t.partyType === "SUPPLIER" && t.partyId) {
      partyName = supplierMap.get(t.partyId) ?? null;
      partyHref = `/suppliers/${t.partyId}`;
    }

    let refLabel: string | null = null;
    let refHref: string | null = null;
    if (t.refId) {
      if (t.refType === "SALE" || t.refType === "SALE_CANCEL") {
        const inv = saleMap.get(t.refId);
        if (inv) {
          refLabel = inv;
          refHref = `/sales/${t.refId}`;
        }
      } else if (t.refType === "PURCHASE" || t.refType === "PURCHASE_CANCEL") {
        const inv = purchaseMap.get(t.refId);
        if (inv) {
          refLabel = inv;
          refHref = `/purchases/${t.refId}`;
        }
      } else if (t.refType === "SALE_RETURN") {
        const sr = saleReturnMap.get(t.refId);
        if (sr) {
          refLabel = `ফেরত (${sr.invoiceNo})`;
          refHref = `/sales/${sr.saleId}`;
        }
      } else if (t.refType === "PURCHASE_RETURN") {
        const pr = purchaseReturnMap.get(t.refId);
        if (pr) {
          refLabel = `ফেরত (${pr.invoiceNo})`;
          refHref = `/purchases/${pr.purchaseId}`;
        }
      } else if (t.refType === "TRANSFER") {
        refLabel = t.refId;
      }
    }

    const canCancelPayment =
      t.status === "POSTED" &&
      (t.category === "CUSTOMER_PAYMENT" || t.category === "SUPPLIER_PAYMENT");

    return {
      id: t.id,
      date: t.date.toISOString(),
      category: t.category,
      categoryLabelBn: TXN_CATEGORY_LABELS_BN[t.category],
      direction: t.direction,
      status: t.status,
      amount: amt.toFixed(2),
      inAmount: isIn ? amt.toFixed(2) : "0.00",
      outAmount: isIn ? "0.00" : amt.toFixed(2),
      runningBalance: running.toFixed(2),
      partyName,
      partyHref,
      refLabel,
      refHref,
      note: t.note,
      createdByName: t.createdBy.name,
      canCancelPayment,
    };
  });

  return {
    id: account.id,
    name: account.name,
    type: account.type,
    openingBalance: round2(account.openingBalance).toFixed(2),
    balance: round2(account.balance).toFixed(2),
    isActive: account.isActive,
    rangeOpeningBalance: rangeOpening.toFixed(2),
    rangeTotalIn: round2(totalIn).toFixed(2),
    rangeTotalOut: round2(totalOut).toFixed(2),
    rangeClosingBalance: running.toFixed(2),
    rows,
  };
}

// ---------------------------------------------------------------------------
// Account CRUD, Owner Capital, and Transfers
// ---------------------------------------------------------------------------

export async function createAccount(
  input: CreateAccountInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string }> {
  const opening = round2(input.openingBalance || "0");
  if (opening.lt(0)) {
    throw new Error("শুরুর ব্যালেন্স নেগেটিভ হতে পারবে না");
  }

  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.account.findFirst({
      where: { name: { equals: input.name.trim(), mode: "insensitive" } },
      select: { id: true },
    });
    if (existing) {
      throw new Error("এই নামে একটি অ্যাকাউন্ট ইতিমধ্যে রয়েছে");
    }

    const account = await tx.account.create({
      data: {
        name: input.name.trim(),
        type: input.type,
        openingBalance: opening.toFixed(2),
        balance: opening.toFixed(2),
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "ACCOUNT_CREATE",
      entity: "Account",
      entityId: account.id,
      after: {
        name: account.name,
        type: account.type,
        openingBalance: opening.toFixed(2),
      },
    });

    return { id: account.id };
  });
}

export async function updateAccount(
  input: UpdateAccountInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new Error("অ্যাকাউন্ট পাওয়া যায়নি");
    }

    const duplicate = await tx.account.findFirst({
      where: {
        id: { not: input.id },
        name: { equals: input.name.trim(), mode: "insensitive" },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error("এই নামে আরেকটি অ্যাকাউন্ট ইতিমধ্যে রয়েছে");
    }

    await tx.account.update({
      where: { id: input.id },
      data: {
        name: input.name.trim(),
        type: input.type,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "ACCOUNT_UPDATE",
      entity: "Account",
      entityId: existing.id,
      before: { name: existing.name, type: existing.type },
      after: { name: input.name.trim(), type: input.type },
    });
  });
}

export async function toggleAccountActive(
  id: string,
  isActive: boolean,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.account.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("অ্যাকাউন্ট পাওয়া যায়নি");
    }

    if (!isActive && !round2(existing.balance).isZero()) {
      throw new Error("ব্যালেন্স শূন্য না হলে অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না");
    }

    await tx.account.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive ? "ACCOUNT_ACTIVATE" : "ACCOUNT_DEACTIVATE",
      entity: "Account",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

export async function recordOwnerCapital(
  input: OwnerCapitalInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ transactionId: string; newBalance: string }> {
  const amount = round2(input.amount);
  if (amount.lte(0)) {
    throw new Error("টাকার পরিমাণ শূন্যের বেশি হতে হবে");
  }
  const date = parseDhakaDateYmd(input.date);

  return prismaClient.$transaction(async (tx) => {
    const account = await tx.account.findUnique({
      where: { id: input.accountId },
      select: { id: true, name: true, balance: true, isActive: true },
    });
    if (!account || !account.isActive) {
      throw new Error("অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const direction: TxnDirection =
      input.type === "OWNER_INVEST" ? "IN" : "OUT";
    const nextBalance =
      direction === "IN"
        ? round2(add(account.balance, amount))
        : round2(sub(account.balance, amount));

    await tx.account.update({
      where: { id: account.id },
      data: { balance: nextBalance.toFixed(2) },
    });

    const txn = await tx.transaction.create({
      data: {
        accountId: account.id,
        date,
        direction,
        amount: amount.toFixed(2),
        category: input.type,
        status: "POSTED",
        refType: input.type,
        refId: null,
        note:
          input.note?.trim() ||
          (input.type === "OWNER_INVEST"
            ? "মালিকের মূলধন বিনিয়োগ"
            : "মালিকের উত্তোলন"),
        createdById: actorId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: input.type,
      entity: "Transaction",
      entityId: txn.id,
      after: {
        accountId: account.id,
        accountName: account.name,
        direction,
        amount: amount.toFixed(2),
        newBalance: nextBalance.toFixed(2),
      },
    });

    return {
      transactionId: txn.id,
      newBalance: nextBalance.toFixed(2),
    };
  });
}

export async function transferBetweenAccounts(
  input: AccountTransferInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{
  transferRef: string;
  fromBalance: string;
  toBalance: string;
  expenseId: string | null;
}> {
  if (input.fromAccountId === input.toAccountId) {
    throw new Error("একই অ্যাকাউন্টে স্থানান্তর করা যাবে না");
  }

  const amount = round2(input.amount);
  const fee = round2(input.fee || "0");
  if (amount.lte(0)) {
    throw new Error("স্থানান্তরের পরিমাণ শূন্যের বেশি হতে হবে");
  }
  if (fee.lt(0)) {
    throw new Error("চার্জের পরিমাণ নেগেটিভ হতে পারবে না");
  }

  const date = parseDhakaDateYmd(input.date);
  const transferRef = `TRF-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

  return prismaClient.$transaction(async (tx) => {
    const [fromAcc, toAcc] = await Promise.all([
      tx.account.findUnique({
        where: { id: input.fromAccountId },
        select: { id: true, name: true, balance: true, isActive: true },
      }),
      tx.account.findUnique({
        where: { id: input.toAccountId },
        select: { id: true, name: true, balance: true, isActive: true },
      }),
    ]);

    if (!fromAcc || !fromAcc.isActive) {
      throw new Error("উৎস অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!toAcc || !toAcc.isActive) {
      throw new Error("গন্তব্য অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const totalDeductFrom = round2(add(amount, fee));
    const nextFromBalance = round2(sub(fromAcc.balance, totalDeductFrom));
    const nextToBalance = round2(add(toAcc.balance, amount));

    await tx.account.update({
      where: { id: fromAcc.id },
      data: { balance: nextFromBalance.toFixed(2) },
    });
    await tx.account.update({
      where: { id: toAcc.id },
      data: { balance: nextToBalance.toFixed(2) },
    });

    const baseNote = input.note?.trim()
      ? `${fromAcc.name} → ${toAcc.name} (${input.note.trim()})`
      : `${fromAcc.name} → ${toAcc.name}`;

    await tx.transaction.create({
      data: {
        accountId: fromAcc.id,
        date,
        direction: "OUT",
        amount: amount.toFixed(2),
        category: "TRANSFER",
        status: "POSTED",
        refType: "TRANSFER",
        refId: transferRef,
        note: baseNote,
        createdById: actorId,
      },
    });

    await tx.transaction.create({
      data: {
        accountId: toAcc.id,
        date,
        direction: "IN",
        amount: amount.toFixed(2),
        category: "TRANSFER",
        status: "POSTED",
        refType: "TRANSFER",
        refId: transferRef,
        note: baseNote,
        createdById: actorId,
      },
    });

    let expenseId: string | null = null;
    if (fee.gt(0)) {
      let feeCategory = await tx.expenseCategory.findUnique({
        where: { name: TRANSFER_FEE_CATEGORY_NAME },
        select: { id: true },
      });
      if (!feeCategory) {
        feeCategory = await tx.expenseCategory.create({
          data: { name: TRANSFER_FEE_CATEGORY_NAME },
          select: { id: true },
        });
      }

      const expense = await tx.expense.create({
        data: {
          categoryId: feeCategory.id,
          accountId: fromAcc.id,
          date,
          amount: fee.toFixed(2),
          status: "POSTED",
          note: `স্থানান্তর চার্জ (${transferRef}): ${baseNote}`,
          createdById: actorId,
        },
      });
      expenseId = expense.id;

      await tx.transaction.create({
        data: {
          accountId: fromAcc.id,
          date,
          direction: "OUT",
          amount: fee.toFixed(2),
          category: "EXPENSE",
          status: "POSTED",
          refType: "EXPENSE",
          refId: expense.id,
          note: `${TRANSFER_FEE_CATEGORY_NAME} (${transferRef})`,
          createdById: actorId,
        },
      });
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "ACCOUNT_TRANSFER",
      entity: "Account",
      entityId: fromAcc.id,
      after: {
        transferRef,
        fromAccountId: fromAcc.id,
        toAccountId: toAcc.id,
        amount: amount.toFixed(2),
        fee: fee.toFixed(2),
        expenseId,
      },
    });

    return {
      transferRef,
      fromBalance: nextFromBalance.toFixed(2),
      toBalance: nextToBalance.toFixed(2),
      expenseId,
    };
  });
}

// ---------------------------------------------------------------------------
// Balance Integrity Check (OWNER)
// ---------------------------------------------------------------------------

export interface BalanceMismatchItem {
  id: string;
  name: string;
  cachedBalance: string;
  expectedBalance: string;
  diff: string;
}

export interface BalanceIntegrityResult {
  accountsChecked: number;
  customersChecked: number;
  suppliersChecked: number;
  totalMismatches: number;
  accountMismatches: BalanceMismatchItem[];
  customerMismatches: BalanceMismatchItem[];
  supplierMismatches: BalanceMismatchItem[];
}

export async function checkBalanceIntegrity(
  prismaClient: typeof db = db,
): Promise<BalanceIntegrityResult> {
  const [
    accounts,
    accountTxnGroups,
    customers,
    sales,
    saleReturns,
    customerTxns,
    suppliers,
    purchases,
    purchaseReturns,
    supplierTxns,
  ] = await Promise.all([
    prismaClient.account.findMany({
      select: { id: true, name: true, openingBalance: true, balance: true },
      orderBy: { name: "asc" },
    }),
    prismaClient.transaction.groupBy({
      by: ["accountId", "direction"],
      where: { status: "POSTED" },
      _sum: { amount: true },
    }),
    prismaClient.customer.findMany({
      select: { id: true, name: true, openingBalance: true, balance: true },
      orderBy: { name: "asc" },
    }),
    prismaClient.sale.findMany({
      where: { status: "POSTED" },
      select: { customerId: true, total: true },
    }),
    prismaClient.saleReturn.findMany({
      where: { sale: { status: "POSTED" } },
      select: { total: true, sale: { select: { customerId: true } } },
    }),
    prismaClient.transaction.findMany({
      where: { partyType: "CUSTOMER", partyId: { not: null }, status: "POSTED" },
      select: { partyId: true, direction: true, amount: true },
    }),
    prismaClient.supplier.findMany({
      select: { id: true, name: true, openingBalance: true, balance: true },
      orderBy: { name: "asc" },
    }),
    prismaClient.purchase.findMany({
      where: { status: "POSTED" },
      select: { supplierId: true, total: true },
    }),
    prismaClient.purchaseReturn.findMany({
      where: { purchase: { status: "POSTED" } },
      select: { total: true, purchase: { select: { supplierId: true } } },
    }),
    prismaClient.transaction.findMany({
      where: { partyType: "SUPPLIER", partyId: { not: null }, status: "POSTED" },
      select: { partyId: true, direction: true, amount: true },
    }),
  ]);

  // (a) Accounts: opening + sum(IN) - sum(OUT)
  const accIn = new Map<string, Decimal>();
  const accOut = new Map<string, Decimal>();
  for (const g of accountTxnGroups) {
    const amt = round2(g._sum.amount ?? 0);
    if (g.direction === "IN") {
      accIn.set(g.accountId, add(accIn.get(g.accountId) ?? 0, amt));
    } else {
      accOut.set(g.accountId, add(accOut.get(g.accountId) ?? 0, amt));
    }
  }

  const accountMismatches: BalanceMismatchItem[] = [];
  for (const a of accounts) {
    const cached = round2(a.balance);
    const expected = round2(
      sub(add(a.openingBalance, accIn.get(a.id) ?? 0), accOut.get(a.id) ?? 0),
    );
    const diff = round2(sub(cached, expected));
    if (!diff.isZero()) {
      accountMismatches.push({
        id: a.id,
        name: a.name,
        cachedBalance: cached.toFixed(2),
        expectedBalance: expected.toFixed(2),
        diff: diff.toFixed(2),
      });
    }
  }

  // (b) Customers: opening + POSTED sales - POSTED saleReturns - IN txns + OUT txns
  const custSales = new Map<string, Decimal>();
  for (const s of sales) {
    custSales.set(s.customerId, add(custSales.get(s.customerId) ?? 0, s.total));
  }
  const custReturns = new Map<string, Decimal>();
  for (const r of saleReturns) {
    const cid = r.sale.customerId;
    custReturns.set(cid, add(custReturns.get(cid) ?? 0, r.total));
  }
  const custNetTxnCredit = new Map<string, Decimal>();
  for (const t of customerTxns) {
    if (!t.partyId) continue;
    const prev = custNetTxnCredit.get(t.partyId) ?? new Decimal(0);
    // IN reduces receivable (+credit); OUT increases receivable (-credit)
    const next =
      t.direction === "IN" ? add(prev, t.amount) : sub(prev, t.amount);
    custNetTxnCredit.set(t.partyId, next);
  }

  const customerMismatches: BalanceMismatchItem[] = [];
  for (const c of customers) {
    const cached = round2(c.balance);
    const expected = round2(
      sub(
        sub(
          add(c.openingBalance, custSales.get(c.id) ?? 0),
          custReturns.get(c.id) ?? 0,
        ),
        custNetTxnCredit.get(c.id) ?? 0,
      ),
    );
    const diff = round2(sub(cached, expected));
    if (!diff.isZero()) {
      customerMismatches.push({
        id: c.id,
        name: c.name,
        cachedBalance: cached.toFixed(2),
        expectedBalance: expected.toFixed(2),
        diff: diff.toFixed(2),
      });
    }
  }

  // (c) Suppliers: opening + POSTED purchases - POSTED purchaseReturns - OUT txns + IN txns
  const supPurchases = new Map<string, Decimal>();
  for (const p of purchases) {
    supPurchases.set(
      p.supplierId,
      add(supPurchases.get(p.supplierId) ?? 0, p.total),
    );
  }
  const supReturns = new Map<string, Decimal>();
  for (const r of purchaseReturns) {
    const sid = r.purchase.supplierId;
    supReturns.set(sid, add(supReturns.get(sid) ?? 0, r.total));
  }
  const supNetTxnCredit = new Map<string, Decimal>();
  for (const t of supplierTxns) {
    if (!t.partyId) continue;
    const prev = supNetTxnCredit.get(t.partyId) ?? new Decimal(0);
    // OUT reduces payable (+credit); IN increases payable (-credit)
    const next =
      t.direction === "OUT" ? add(prev, t.amount) : sub(prev, t.amount);
    supNetTxnCredit.set(t.partyId, next);
  }

  const supplierMismatches: BalanceMismatchItem[] = [];
  for (const s of suppliers) {
    const cached = round2(s.balance);
    const expected = round2(
      sub(
        sub(
          add(s.openingBalance, supPurchases.get(s.id) ?? 0),
          supReturns.get(s.id) ?? 0,
        ),
        supNetTxnCredit.get(s.id) ?? 0,
      ),
    );
    const diff = round2(sub(cached, expected));
    if (!diff.isZero()) {
      supplierMismatches.push({
        id: s.id,
        name: s.name,
        cachedBalance: cached.toFixed(2),
        expectedBalance: expected.toFixed(2),
        diff: diff.toFixed(2),
      });
    }
  }

  // Unused helper safeguard
  void toDec;

  return {
    accountsChecked: accounts.length,
    customersChecked: customers.length,
    suppliersChecked: suppliers.length,
    totalMismatches:
      accountMismatches.length +
      customerMismatches.length +
      supplierMismatches.length,
    accountMismatches,
    customerMismatches,
    supplierMismatches,
  };
}
