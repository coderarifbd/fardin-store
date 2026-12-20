import Decimal from "decimal.js";
import { differenceInCalendarDays } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import type {
  AccountType,
  DocStatus,
  PartyType,
  Role,
} from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import {
  add,
  round2,
  sub,
  toDec,
  type DecimalInput,
} from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  CancelPaymentInput,
  PaySupplierInput,
  ReceiveCustomerPaymentInput,
} from "@/lib/validations/payment";

export interface PaymentAllocationItem {
  invoiceId: string;
  invoiceNo: string;
  amount: string;
}

export interface PaymentReceiptData {
  id: string;
  partyType: PartyType;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  partyAddress: string | null;
  accountName: string;
  date: string;
  amount: string;
  previousDue: string;
  remainingDue: string;
  status: DocStatus;
  allocations: PaymentAllocationItem[];
  note: string | null;
  createdByName: string;
}

function parseDhakaDateYmd(ymd: string): Date {
  return fromZonedTime(`${ymd}T12:00:00.000`, DHAKA_TZ);
}

/**
 * Allocate a payment amount across due invoices:
 * - If preferredInvoiceId is specified, allocate up to that invoice's due first.
 * - Then cascade any remainder FIFO across the remaining due invoices (oldest first).
 */
export function allocateFifoInvoices(
  amountInput: DecimalInput,
  dueInvoices: readonly { id: string; invoiceNo: string; due: DecimalInput }[],
  preferredInvoiceId?: string | null,
): PaymentAllocationItem[] {
  let remaining = round2(amountInput);
  if (remaining.lte(0) || dueInvoices.length === 0) {
    return [];
  }

  const ordered = [...dueInvoices];
  if (preferredInvoiceId) {
    const idx = ordered.findIndex((inv) => inv.id === preferredInvoiceId);
    if (idx > 0) {
      const [pref] = ordered.splice(idx, 1);
      ordered.unshift(pref);
    }
  }

  const allocations: PaymentAllocationItem[] = [];
  for (const inv of ordered) {
    if (remaining.lte(0)) break;
    const invDue = round2(inv.due);
    if (invDue.lte(0)) continue;

    const alloc = Decimal.min(remaining, invDue);
    allocations.push({
      invoiceId: inv.id,
      invoiceNo: inv.invoiceNo,
      amount: alloc.toFixed(2),
    });
    remaining = round2(sub(remaining, alloc));
  }

  return allocations;
}

// ---------------------------------------------------------------------------
// Receive Customer Payment (বাকি আদায়)
// ---------------------------------------------------------------------------

export async function receiveCustomerPayment(
  input: ReceiveCustomerPaymentInput,
  actor: { id: string; name: string; role: Role },
  prismaClient: typeof db = db,
): Promise<PaymentReceiptData> {
  const amount = round2(input.amount);
  if (amount.lte(0)) {
    throw new Error("আদায়ের পরিমাণ শূন্যের বেশি হতে হবে");
  }
  const payDate = parseDhakaDateYmd(input.date);

  return prismaClient.$transaction(async (tx) => {
    const [customer, account] = await Promise.all([
      tx.customer.findUnique({
        where: { id: input.customerId },
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          balance: true,
          isWalkIn: true,
          isActive: true,
        },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: {
          id: true,
          name: true,
          type: true,
          balance: true,
          isActive: true,
        },
      }),
    ]);

    if (!customer || !customer.isActive) {
      throw new Error("কাস্টমার পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (customer.isWalkIn) {
      throw new Error("সাধারণ ক্রেতার (Walk-in) বাকি আদায় করা যাবে না");
    }
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    // CASHIER can receive customer due payments ONLY into Cash
    if (actor.role === "CASHIER" && account.type !== "CASH") {
      throw new Error(
        "ক্যাশিয়ার শুধুমাত্র ক্যাশ অ্যাকাউন্টে বাকি আদায় করতে পারবেন",
      );
    }

    const previousDue = round2(customer.balance);
    if (previousDue.lte(0)) {
      throw new Error("এই কাস্টমারের কোনো বাকি নেই");
    }
    if (amount.gt(previousDue)) {
      throw new Error(
        `আদায়ের পরিমাণ বর্তমান বাকি (৳${previousDue.toFixed(2)}) এর চেয়ে বেশি হতে পারবে না`,
      );
    }

    // Fetch due POSTED sales oldest-first for FIFO allocation
    const dueSales = await tx.sale.findMany({
      where: {
        customerId: customer.id,
        status: "POSTED",
        due: { gt: 0 },
      },
      select: { id: true, invoiceNo: true, paid: true, due: true },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });

    if (
      input.saleId &&
      !dueSales.some((s) => s.id === input.saleId)
    ) {
      throw new Error("নির্বাচিত বিক্রয় মেমোতে কোনো বাকি নেই");
    }

    const allocations = allocateFifoInvoices(amount, dueSales, input.saleId);

    // Update allocated sales' paid & due
    const saleMap = new Map(dueSales.map((s) => [s.id, s]));
    for (const alloc of allocations) {
      const s = saleMap.get(alloc.invoiceId)!;
      const allocDec = round2(alloc.amount);
      const nextPaid = round2(add(s.paid, allocDec));
      const nextDue = Decimal.max(0, round2(sub(s.due, allocDec)));
      await tx.sale.update({
        where: { id: s.id },
        data: {
          paid: nextPaid.toFixed(2),
          due: nextDue.toFixed(2),
        },
      });
    }

    const remainingDue = round2(sub(previousDue, amount));
    const nextAccBalance = round2(add(account.balance, amount));

    await tx.customer.update({
      where: { id: customer.id },
      data: { balance: remainingDue.toFixed(2) },
    });

    await tx.account.update({
      where: { id: account.id },
      data: { balance: nextAccBalance.toFixed(2) },
    });

    const singleSaleRef =
      allocations.length === 1 ? allocations[0].invoiceId : null;
    const allocSummary =
      allocations.length > 0
        ? allocations.map((a) => a.invoiceNo).join(", ")
        : null;
    const noteText = input.note?.trim()
      ? input.note.trim()
      : allocSummary
        ? `মেমো: ${allocSummary}`
        : null;

    const txn = await tx.transaction.create({
      data: {
        accountId: account.id,
        date: payDate,
        direction: "IN",
        amount: amount.toFixed(2),
        category: "CUSTOMER_PAYMENT",
        status: "POSTED",
        refType: singleSaleRef ? "SALE" : "CUSTOMER_PAYMENT",
        refId: singleSaleRef,
        partyType: "CUSTOMER",
        partyId: customer.id,
        note: noteText,
        createdById: actor.id,
      },
    });

    if (allocations.length > 0) {
      await tx.paymentAllocation.createMany({
        data: allocations.map((a) => ({
          transactionId: txn.id,
          saleId: a.invoiceId,
          amount: a.amount,
        })),
      });
    }

    await writeAuditLog(tx, {
      userId: actor.id,
      action: "CUSTOMER_PAYMENT_CREATE",
      entity: "Transaction",
      entityId: txn.id,
      after: {
        customerId: customer.id,
        accountId: account.id,
        amount: amount.toFixed(2),
        previousDue: previousDue.toFixed(2),
        remainingDue: remainingDue.toFixed(2),
        allocations: allocations.map((a) => ({
          invoiceId: a.invoiceId,
          invoiceNo: a.invoiceNo,
          amount: a.amount,
        })),
      },
    });

    return {
      id: txn.id,
      partyType: "CUSTOMER",
      partyId: customer.id,
      partyName: customer.name,
      partyPhone: customer.phone,
      partyAddress: customer.address,
      accountName: account.name,
      date: payDate.toISOString(),
      amount: amount.toFixed(2),
      previousDue: previousDue.toFixed(2),
      remainingDue: remainingDue.toFixed(2),
      status: "POSTED",
      allocations,
      note: noteText,
      createdByName: actor.name,
    };
  });
}

// ---------------------------------------------------------------------------
// Pay Supplier (পরিশোধ)
// ---------------------------------------------------------------------------

export async function paySupplier(
  input: PaySupplierInput,
  actor: { id: string; name: string },
  prismaClient: typeof db = db,
): Promise<PaymentReceiptData> {
  const amount = round2(input.amount);
  if (amount.lte(0)) {
    throw new Error("পরিশোধের পরিমাণ শূন্যের বেশি হতে হবে");
  }
  const payDate = parseDhakaDateYmd(input.date);

  return prismaClient.$transaction(async (tx) => {
    const [supplier, account] = await Promise.all([
      tx.supplier.findUnique({
        where: { id: input.supplierId },
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          balance: true,
          isActive: true,
        },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: {
          id: true,
          name: true,
          type: true,
          balance: true,
          isActive: true,
        },
      }),
    ]);

    if (!supplier || !supplier.isActive) {
      throw new Error("সাপ্লায়ার পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const previousDue = round2(supplier.balance);
    if (previousDue.lte(0)) {
      throw new Error("এই সাপ্লায়ারের কাছে কোনো বাকি নেই");
    }
    if (amount.gt(previousDue)) {
      throw new Error(
        `পরিশোধের পরিমাণ বর্তমান দেনা (৳${previousDue.toFixed(2)}) এর চেয়ে বেশি হতে পারবে না`,
      );
    }

    const duePurchases = await tx.purchase.findMany({
      where: {
        supplierId: supplier.id,
        status: "POSTED",
        due: { gt: 0 },
      },
      select: { id: true, invoiceNo: true, paid: true, due: true },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });

    if (
      input.purchaseId &&
      !duePurchases.some((p) => p.id === input.purchaseId)
    ) {
      throw new Error("নির্বাচিত ক্রয় ইনভয়েসে কোনো বাকি নেই");
    }

    const allocations = allocateFifoInvoices(
      amount,
      duePurchases,
      input.purchaseId,
    );

    const purchaseMap = new Map(duePurchases.map((p) => [p.id, p]));
    for (const alloc of allocations) {
      const p = purchaseMap.get(alloc.invoiceId)!;
      const allocDec = round2(alloc.amount);
      const nextPaid = round2(add(p.paid, allocDec));
      const nextDue = Decimal.max(0, round2(sub(p.due, allocDec)));
      await tx.purchase.update({
        where: { id: p.id },
        data: {
          paid: nextPaid.toFixed(2),
          due: nextDue.toFixed(2),
        },
      });
    }

    const remainingDue = round2(sub(previousDue, amount));
    const nextAccBalance = round2(sub(account.balance, amount));

    await tx.supplier.update({
      where: { id: supplier.id },
      data: { balance: remainingDue.toFixed(2) },
    });

    await tx.account.update({
      where: { id: account.id },
      data: { balance: nextAccBalance.toFixed(2) },
    });

    const singlePurRef =
      allocations.length === 1 ? allocations[0].invoiceId : null;
    const allocSummary =
      allocations.length > 0
        ? allocations.map((a) => a.invoiceNo).join(", ")
        : null;
    const noteText = input.note?.trim()
      ? input.note.trim()
      : allocSummary
        ? `ইনভয়েস: ${allocSummary}`
        : null;

    const txn = await tx.transaction.create({
      data: {
        accountId: account.id,
        date: payDate,
        direction: "OUT",
        amount: amount.toFixed(2),
        category: "SUPPLIER_PAYMENT",
        status: "POSTED",
        refType: singlePurRef ? "PURCHASE" : "SUPPLIER_PAYMENT",
        refId: singlePurRef,
        partyType: "SUPPLIER",
        partyId: supplier.id,
        note: noteText,
        createdById: actor.id,
      },
    });

    if (allocations.length > 0) {
      await tx.paymentAllocation.createMany({
        data: allocations.map((a) => ({
          transactionId: txn.id,
          purchaseId: a.invoiceId,
          amount: a.amount,
        })),
      });
    }

    await writeAuditLog(tx, {
      userId: actor.id,
      action: "SUPPLIER_PAYMENT_CREATE",
      entity: "Transaction",
      entityId: txn.id,
      after: {
        supplierId: supplier.id,
        accountId: account.id,
        amount: amount.toFixed(2),
        previousDue: previousDue.toFixed(2),
        remainingDue: remainingDue.toFixed(2),
        allocations: allocations.map((a) => ({
          invoiceId: a.invoiceId,
          invoiceNo: a.invoiceNo,
          amount: a.amount,
        })),
      },
    });

    return {
      id: txn.id,
      partyType: "SUPPLIER",
      partyId: supplier.id,
      partyName: supplier.name,
      partyPhone: supplier.phone,
      partyAddress: supplier.address,
      accountName: account.name,
      date: payDate.toISOString(),
      amount: amount.toFixed(2),
      previousDue: previousDue.toFixed(2),
      remainingDue: remainingDue.toFixed(2),
      status: "POSTED",
      allocations,
      note: noteText,
      createdByName: actor.name,
    };
  });
}

// ---------------------------------------------------------------------------
// Cancel Payment (OWNER / MANAGER)
// ---------------------------------------------------------------------------

export async function cancelPayment(
  input: CancelPaymentInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("বাতিলের কারণ লিখুন");
  }

  await prismaClient.$transaction(async (tx) => {
    const txn = await tx.transaction.findUnique({
      where: { id: input.transactionId },
      include: {
        account: { select: { id: true, balance: true } },
        allocations: true,
      },
    });

    if (!txn) {
      throw new Error("পেমেন্ট লেনদেন পাওয়া যায়নি");
    }
    if (
      txn.category !== "CUSTOMER_PAYMENT" &&
      txn.category !== "SUPPLIER_PAYMENT"
    ) {
      throw new Error("শুধুমাত্র কাস্টমার বা সাপ্লায়ার পেমেন্ট বাতিল করা যাবে");
    }
    if (txn.status === "CANCELLED") {
      throw new Error("এই পেমেন্টটি ইতিমধ্যে বাতিল করা হয়েছে");
    }

    const amount = round2(txn.amount);
    const cancelledAt = dhakaNow();

    // Mark original transaction CANCELLED
    await tx.transaction.update({
      where: { id: txn.id },
      data: {
        status: "CANCELLED",
        cancelledAt,
        cancelReason: reason,
        note: txn.note
          ? `${txn.note} [বাতিল: ${reason}]`
          : `[বাতিল: ${reason}]`,
      },
    });

    if (txn.category === "CUSTOMER_PAYMENT") {
      // Reverse account: OUT
      const nextAccBalance = round2(sub(txn.account.balance, amount));
      await tx.account.update({
        where: { id: txn.accountId },
        data: { balance: nextAccBalance.toFixed(2) },
      });

      // Reverse transaction record (status CANCELLED so POSTED-only sums never double-subtract)
      await tx.transaction.create({
        data: {
          accountId: txn.accountId,
          date: cancelledAt,
          direction: "OUT",
          amount: amount.toFixed(2),
          category: "REFUND",
          status: "CANCELLED",
          cancelledAt,
          cancelReason: reason,
          refType: "PAYMENT_CANCEL",
          refId: txn.id,
          partyType: "CUSTOMER",
          partyId: txn.partyId,
          note: `পেমেন্ট বাতিল: ${reason}`,
          createdById: actorId,
        },
      });

      // Restore customer balance (+amount)
      if (txn.partyId) {
        const customer = await tx.customer.findUnique({
          where: { id: txn.partyId },
          select: { id: true, balance: true },
        });
        if (customer) {
          const nextBal = round2(add(customer.balance, amount));
          await tx.customer.update({
            where: { id: customer.id },
            data: { balance: nextBal.toFixed(2) },
          });
        }
      }

      // Restore allocated sales' paid & due (single batched lookup instead of N+1)
      const saleAllocIds = txn.allocations
        .map((a) => a.saleId)
        .filter((id): id is string => Boolean(id));
      if (saleAllocIds.length > 0) {
        const allocatedSales = await tx.sale.findMany({
          where: { id: { in: saleAllocIds } },
          select: { id: true, paid: true, due: true, total: true },
        });
        const saleMap = new Map(allocatedSales.map((s) => [s.id, s]));
        for (const alloc of txn.allocations) {
          if (!alloc.saleId) continue;
          const sale = saleMap.get(alloc.saleId);
          if (!sale) continue;
          const allocDec = round2(alloc.amount);
          const nextPaid = Decimal.max(0, round2(sub(sale.paid, allocDec)));
          const nextDue = Decimal.min(
            round2(sale.total),
            round2(add(sale.due, allocDec)),
          );
          await tx.sale.update({
            where: { id: sale.id },
            data: {
              paid: nextPaid.toFixed(2),
              due: nextDue.toFixed(2),
            },
          });
        }
      }
    } else {
      // SUPPLIER_PAYMENT -> Reverse account: IN
      const nextAccBalance = round2(add(txn.account.balance, amount));
      await tx.account.update({
        where: { id: txn.accountId },
        data: { balance: nextAccBalance.toFixed(2) },
      });

      await tx.transaction.create({
        data: {
          accountId: txn.accountId,
          date: cancelledAt,
          direction: "IN",
          amount: amount.toFixed(2),
          category: "REFUND",
          status: "CANCELLED",
          cancelledAt,
          cancelReason: reason,
          refType: "PAYMENT_CANCEL",
          refId: txn.id,
          partyType: "SUPPLIER",
          partyId: txn.partyId,
          note: `পেমেন্ট বাতিল: ${reason}`,
          createdById: actorId,
        },
      });

      // Restore supplier balance (+amount)
      if (txn.partyId) {
        const supplier = await tx.supplier.findUnique({
          where: { id: txn.partyId },
          select: { id: true, balance: true },
        });
        if (supplier) {
          const nextBal = round2(add(supplier.balance, amount));
          await tx.supplier.update({
            where: { id: supplier.id },
            data: { balance: nextBal.toFixed(2) },
          });
        }
      }

      // Restore allocated purchases' paid & due (single batched lookup instead of N+1)
      const purchaseAllocIds = txn.allocations
        .map((a) => a.purchaseId)
        .filter((id): id is string => Boolean(id));
      if (purchaseAllocIds.length > 0) {
        const allocatedPurchases = await tx.purchase.findMany({
          where: { id: { in: purchaseAllocIds } },
          select: { id: true, paid: true, due: true, total: true },
        });
        const purchaseMap = new Map(allocatedPurchases.map((p) => [p.id, p]));
        for (const alloc of txn.allocations) {
          if (!alloc.purchaseId) continue;
          const purchase = purchaseMap.get(alloc.purchaseId);
          if (!purchase) continue;
          const allocDec = round2(alloc.amount);
          const nextPaid = Decimal.max(0, round2(sub(purchase.paid, allocDec)));
          const nextDue = Decimal.min(
            round2(purchase.total),
            round2(add(purchase.due, allocDec)),
          );
          await tx.purchase.update({
            where: { id: purchase.id },
            data: {
              paid: nextPaid.toFixed(2),
              due: nextDue.toFixed(2),
            },
          });
        }
      }
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PAYMENT_CANCEL",
      entity: "Transaction",
      entityId: txn.id,
      before: {
        status: "POSTED",
        category: txn.category,
        amount: amount.toFixed(2),
      },
      after: {
        status: "CANCELLED",
        reason,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Queries for Payment Dialog, Recent Payments, and /dues
// ---------------------------------------------------------------------------

export interface PaymentFormContextData {
  partyType: PartyType;
  partyId: string;
  partyName: string;
  partyPhone: string | null;
  currentBalance: string;
  accounts: Array<{
    id: string;
    name: string;
    type: AccountType;
    balance: string | null; // null for CASHIER
  }>;
  dueInvoices: Array<{
    id: string;
    invoiceNo: string;
    date: string;
    total: string;
    due: string;
  }>;
}

export async function getPaymentFormContext(
  partyType: PartyType,
  partyId: string,
  actorRole: Role,
): Promise<PaymentFormContextData | null> {
  const isCashier = actorRole === "CASHIER";
  if (isCashier && partyType === "SUPPLIER") {
    throw new Error("ক্যাশিয়ার সাপ্লায়ার পরিশোধ করতে পারবেন না");
  }

  const accountWhere = isCashier
    ? { isActive: true, type: "CASH" as const }
    : { isActive: true };

  if (partyType === "CUSTOMER") {
    const [customer, accounts, dueSales] = await Promise.all([
      db.customer.findUnique({
        where: { id: partyId },
        select: {
          id: true,
          name: true,
          phone: true,
          balance: true,
          isWalkIn: true,
          isActive: true,
        },
      }),
      db.account.findMany({
        where: accountWhere,
        select: { id: true, name: true, type: true, balance: true },
        orderBy: [{ type: "asc" }, { name: "asc" }],
      }),
      db.sale.findMany({
        where: { customerId: partyId, status: "POSTED", due: { gt: 0 } },
        select: { id: true, invoiceNo: true, date: true, total: true, due: true },
        orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      }),
    ]);

    if (!customer || !customer.isActive || customer.isWalkIn) return null;

    return {
      partyType: "CUSTOMER",
      partyId: customer.id,
      partyName: customer.name,
      partyPhone: customer.phone,
      currentBalance: round2(customer.balance).toFixed(2),
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        balance: isCashier ? null : round2(a.balance).toFixed(2),
      })),
      dueInvoices: dueSales.map((s) => ({
        id: s.id,
        invoiceNo: s.invoiceNo,
        date: s.date.toISOString(),
        total: round2(s.total).toFixed(2),
        due: round2(s.due).toFixed(2),
      })),
    };
  }

  const [supplier, accounts, duePurchases] = await Promise.all([
    db.supplier.findUnique({
      where: { id: partyId },
      select: {
        id: true,
        name: true,
        phone: true,
        balance: true,
        isActive: true,
      },
    }),
    db.account.findMany({
      where: accountWhere,
      select: { id: true, name: true, type: true, balance: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    db.purchase.findMany({
      where: { supplierId: partyId, status: "POSTED", due: { gt: 0 } },
      select: { id: true, invoiceNo: true, date: true, total: true, due: true },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    }),
  ]);

  if (!supplier || !supplier.isActive) return null;

  return {
    partyType: "SUPPLIER",
    partyId: supplier.id,
    partyName: supplier.name,
    partyPhone: supplier.phone,
    currentBalance: round2(supplier.balance).toFixed(2),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: round2(a.balance).toFixed(2),
    })),
    dueInvoices: duePurchases.map((p) => ({
      id: p.id,
      invoiceNo: p.invoiceNo,
      date: p.date.toISOString(),
      total: round2(p.total).toFixed(2),
      due: round2(p.due).toFixed(2),
    })),
  };
}

export async function getPartyRecentPayments(
  partyType: PartyType,
  partyId: string,
  partyInfo: {
    name: string;
    phone: string | null;
    address: string | null;
    balance: string;
  },
): Promise<PaymentReceiptData[]> {
  const category =
    partyType === "CUSTOMER" ? "CUSTOMER_PAYMENT" : "SUPPLIER_PAYMENT";

  const txns = await db.transaction.findMany({
    where: {
      partyType,
      partyId,
      category,
    },
    include: {
      account: { select: { name: true } },
      createdBy: { select: { name: true } },
      allocations: {
        include: {
          sale: { select: { invoiceNo: true } },
          purchase: { select: { invoiceNo: true } },
        },
      },
    },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 25,
  });

  return txns.map((t) => {
    const amt = round2(t.amount);
    const curDue = round2(partyInfo.balance);
    const mappedAllocs: PaymentAllocationItem[] = t.allocations
      .map((a) => ({
        invoiceId: a.saleId ?? a.purchaseId ?? a.id,
        invoiceNo: a.sale?.invoiceNo ?? a.purchase?.invoiceNo ?? "",
        amount: round2(a.amount).toFixed(2),
      }))
      .filter((a) => a.invoiceNo !== "");

    return {
      id: t.id,
      partyType,
      partyId,
      partyName: partyInfo.name,
      partyPhone: partyInfo.phone,
      partyAddress: partyInfo.address,
      accountName: t.account.name,
      date: t.date.toISOString(),
      amount: amt.toFixed(2),
      previousDue: round2(add(curDue, amt)).toFixed(2),
      remainingDue: curDue.toFixed(2),
      status: t.status,
      allocations: mappedAllocs,
      note: t.note,
      createdByName: t.createdBy.name,
    };
  });
}

export type AgeBucketKey = "0_30" | "31_60" | "61_90" | "90_PLUS";

export const AGE_BUCKET_LABELS_BN: Record<AgeBucketKey, string> = {
  "0_30": "০–৩০ দিন",
  "31_60": "৩১–৬০ দিন",
  "61_90": "৬১–৯০ দিন",
  "90_PLUS": "৯০+ দিন",
};

export function computeAgeBucket(
  oldestDate: Date,
  now: Date = dhakaNow(),
): { days: number; bucket: AgeBucketKey; labelBn: string } {
  const nowDhaka = toZonedTime(now, DHAKA_TZ);
  const oldDhaka = toZonedTime(oldestDate, DHAKA_TZ);
  const days = Math.max(0, differenceInCalendarDays(nowDhaka, oldDhaka));

  let bucket: AgeBucketKey = "0_30";
  if (days > 90) bucket = "90_PLUS";
  else if (days > 60) bucket = "61_90";
  else if (days > 30) bucket = "31_60";

  return { days, bucket, labelBn: AGE_BUCKET_LABELS_BN[bucket] };
}

export interface DuePartyRow {
  id: string;
  name: string;
  phone: string | null;
  balance: string;
  oldestDueDate: string;
  daysOverdue: number;
  ageBucket: AgeBucketKey;
  ageBucketLabelBn: string;
}

export interface DuesOverviewData {
  totalReceivable: string;
  totalPayable: string;
  netPosition: string;
  customers: DuePartyRow[];
  suppliers: DuePartyRow[];
}

export async function getDuesOverview(): Promise<DuesOverviewData> {
  const now = dhakaNow();

  // Flat groupBy queries avoid correlated per-row subqueries on sales/purchases
  const [customers, suppliers, oldestCustomerSales, oldestSupplierPurchases] =
    await Promise.all([
      db.customer.findMany({
        where: { isWalkIn: false, balance: { gt: 0 } },
        select: {
          id: true,
          name: true,
          phone: true,
          balance: true,
          createdAt: true,
        },
        orderBy: { balance: "desc" },
      }),
      db.supplier.findMany({
        where: { balance: { gt: 0 } },
        select: {
          id: true,
          name: true,
          phone: true,
          balance: true,
          createdAt: true,
        },
        orderBy: { balance: "desc" },
      }),
      db.sale.groupBy({
        by: ["customerId"],
        where: { status: "POSTED", due: { gt: 0 } },
        _min: { date: true },
      }),
      db.purchase.groupBy({
        by: ["supplierId"],
        where: { status: "POSTED", due: { gt: 0 } },
        _min: { date: true },
      }),
    ]);

  const oldestSaleByCustomer = new Map(
    oldestCustomerSales.map((g) => [g.customerId, g._min.date]),
  );
  const oldestPurchaseBySupplier = new Map(
    oldestSupplierPurchases.map((g) => [g.supplierId, g._min.date]),
  );

  let totalReceivable = new Decimal(0);
  const customerRows: DuePartyRow[] = customers.map((c) => {
    const bal = round2(c.balance);
    totalReceivable = add(totalReceivable, bal);
    const oldest = oldestSaleByCustomer.get(c.id) ?? c.createdAt;
    const age = computeAgeBucket(oldest, now);
    return {
      id: c.id,
      name: c.name,
      phone: c.phone,
      balance: bal.toFixed(2),
      oldestDueDate: oldest.toISOString(),
      daysOverdue: age.days,
      ageBucket: age.bucket,
      ageBucketLabelBn: age.labelBn,
    };
  });

  let totalPayable = new Decimal(0);
  const supplierRows: DuePartyRow[] = suppliers.map((s) => {
    const bal = round2(s.balance);
    totalPayable = add(totalPayable, bal);
    const oldest = oldestPurchaseBySupplier.get(s.id) ?? s.createdAt;
    const age = computeAgeBucket(oldest, now);
    return {
      id: s.id,
      name: s.name,
      phone: s.phone,
      balance: bal.toFixed(2),
      oldestDueDate: oldest.toISOString(),
      daysOverdue: age.days,
      ageBucket: age.bucket,
      ageBucketLabelBn: age.labelBn,
    };
  });

  void toDec;

  return {
    totalReceivable: round2(totalReceivable).toFixed(2),
    totalPayable: round2(totalPayable).toFixed(2),
    netPosition: round2(sub(totalReceivable, totalPayable)).toFixed(2),
    customers: customerRows,
    suppliers: supplierRows,
  };
}
