import Decimal from "decimal.js";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type {
  AccountType,
  DocStatus,
  Prisma,
  Role,
} from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow, type DateRange } from "@/lib/dates";
import {
  add,
  div,
  mul,
  round2,
  sub,
  toBanglaDigits,
  toDec,
  type DecimalInput,
} from "@/lib/money";
import { computeProfitPctOverCost } from "@/lib/purchase-pricing";
import {
  buildRevisionChanges,
  type RevisionHistoryEntry,
  type RevisionLineSnapshot,
  type RevisionSnapshotData,
} from "@/lib/revision-utils";
import { digitVariants, tokenizeQuery } from "@/lib/search-utils";
import { writeAuditLog } from "@/lib/services/audit";
import { smartSearchProducts } from "@/lib/services/product-search";
import { computeNewWeightedAvg } from "@/lib/services/purchase";
import {
  isSaleReturnAllowedForActor,
  type SaleReturnSlipData,
} from "@/lib/services/returns";
import {
  formatStock,
  toBase,
  validateQty,
  type QtyUnitLike,
} from "@/lib/units-core";
import type {
  CreateSaleInput,
  EditPostedSaleInput,
  SalePaymentInput,
} from "@/lib/validations/sale";

export const SALES_PAGE_SIZE = 25;
export const CASHIER_EDIT_WINDOW_MS = 30 * 60 * 1000;

export function saleActivePaymentRefType(revisionCount: number): string {
  return revisionCount <= 0 ? "SALE" : `SALE_AMEND_V${revisionCount}`;
}

export function isSaleEditAllowedForActor(
  sale: {
    status: DocStatus;
    createdById: string;
    createdAt: Date;
    returnCount: number;
    postedAllocationCount: number;
  },
  actor: { id: string; role: Role },
  now: Date = new Date(),
): { allowed: boolean; reason?: string } {
  if (sale.status !== "POSTED") {
    return { allowed: false, reason: "শুধুমাত্র পোস্টেড বিক্রয় এডিট করা যাবে" };
  }
  if (sale.returnCount > 0) {
    return {
      allowed: false,
      reason: "এই বিক্রয়ে ফেরত এন্ট্রি আছে — আগে ফেরত বাতিল করুন",
    };
  }
  if (actor.role === "OWNER" || actor.role === "MANAGER") {
    return { allowed: true };
  }
  // CASHIER rules: own sale, within 30 minutes, before any payment allocation or return
  if (sale.createdById !== actor.id) {
    return {
      allowed: false,
      reason: "ক্যাশিয়ার শুধুমাত্র নিজের বিক্রয় এডিট করতে পারবেন",
    };
  }
  if (sale.postedAllocationCount > 0) {
    return {
      allowed: false,
      reason:
        "এই বিক্রয়ে ইতিমধ্যে বাকি আদায় হয়েছে — ক্যাশিয়ার এডিট করতে পারবেন না",
    };
  }
  const elapsedMs = now.getTime() - sale.createdAt.getTime();
  if (elapsedMs > CASHIER_EDIT_WINDOW_MS) {
    return {
      allowed: false,
      reason:
        "বিক্রয়ের ৩০ মিনিট পার হয়ে গেছে — এখন শুধুমাত্র মালিক বা ম্যানেজার এডিট করতে পারবেন",
    };
  }
  return { allowed: true };
}

export interface RawSaleLineForCalc {
  productId: string;
  unitId: string;
  qty: DecimalInput;
  factor: DecimalInput;
  unitPrice: DecimalInput;
  lineDiscount: DecimalInput;
  avgCost: DecimalInput;
  unit: QtyUnitLike;
  setSalePrice: Decimal | null;
}

export interface ComputedSaleLine {
  productId: string;
  unitId: string;
  qty: Decimal;
  factor: Decimal;
  qtyBase: Decimal;
  unitPrice: Decimal;
  discount: Decimal;
  lineTotal: Decimal;
  costPerBase: Decimal;
  costTotal: Decimal;
}

export interface ComputedSaleSummary {
  lines: ComputedSaleLine[];
  subtotal: Decimal;
  discount: Decimal;
  total: Decimal;
  costTotal: Decimal;
  grossProfit: Decimal;
}

export function computeSetUnitSalePrice(
  unitSalePrice: DecimalInput | null | undefined,
  baseSalePrice: DecimalInput | null | undefined,
  factor: DecimalInput,
): Decimal | null {
  if (unitSalePrice !== null && unitSalePrice !== undefined && String(unitSalePrice).trim() !== "") {
    return round2(unitSalePrice);
  }
  if (baseSalePrice !== null && baseSalePrice !== undefined && String(baseSalePrice).trim() !== "") {
    return round2(mul(baseSalePrice, factor));
  }
  return null;
}

export function computeSaleLines(params: {
  items: readonly RawSaleLineForCalc[];
  invoiceDiscount: DecimalInput;
  actorRole: Role;
  cashierMaxDiscountPct?: DecimalInput;
}): ComputedSaleSummary {
  if (params.items.length === 0) {
    throw new Error("কার্টে কমপক্ষে একটি প্রোডাক্ট যোগ করুন");
  }

  const lines: ComputedSaleLine[] = params.items.map((item) => {
    const qty = validateQty(item.qty, item.unit);
    const factor = toDec(item.factor).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    if (!factor.isFinite() || factor.lte(0)) {
      throw new Error("ইউনিট ফ্যাক্টর শূন্যের বেশি হতে হবে");
    }

    const unitPrice = round2(item.unitPrice);
    if (unitPrice.lt(0)) {
      throw new Error("বিক্রয় মূল্য নেগেটিভ হতে পারবে না");
    }

    if (
      params.actorRole === "CASHIER" &&
      item.setSalePrice !== null &&
      unitPrice.lt(item.setSalePrice)
    ) {
      throw new Error("ক্যাশিয়ার নির্ধারিত বিক্রয় মূল্যের নিচে দাম কমাতে পারবেন না");
    }

    const lineGross = round2(mul(qty, unitPrice));
    const discount = round2(item.lineDiscount || 0);
    if (discount.lt(0) || discount.gt(lineGross)) {
      throw new Error("লাইনের ছাড় সঠিক নয়");
    }

    const lineTotal = round2(sub(lineGross, discount));
    const qtyBase = toBase(qty, factor).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );
    const costPerBase = round2(item.avgCost);
    const costTotal = round2(mul(qtyBase, costPerBase));

    return {
      productId: item.productId,
      unitId: item.unitId,
      qty,
      factor,
      qtyBase,
      unitPrice,
      discount,
      lineTotal,
      costPerBase,
      costTotal,
    };
  });

  const subtotal = round2(
    lines.reduce((acc, l) => add(acc, l.lineTotal), new Decimal(0)),
  );
  const discount = round2(params.invoiceDiscount || 0);
  if (discount.lt(0) || discount.gt(subtotal)) {
    throw new Error("মোট ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না");
  }

  const total = round2(sub(subtotal, discount));

  if (
    params.actorRole === "CASHIER" &&
    params.cashierMaxDiscountPct !== undefined
  ) {
    const maxPct = round2(params.cashierMaxDiscountPct);
    const grossBeforeDiscounts = round2(
      lines.reduce(
        (acc, l) => add(acc, round2(mul(l.qty, l.unitPrice))),
        new Decimal(0),
      ),
    );
    const totalDiscount = round2(sub(grossBeforeDiscounts, total));
    if (grossBeforeDiscounts.gt(0) && totalDiscount.gt(0)) {
      const actualPct = mul(div(totalDiscount, grossBeforeDiscounts), 100);
      if (actualPct.gt(maxPct.plus("0.001"))) {
        throw new Error(
          `ক্যাশিয়ার সর্বোচ্চ ${toBanglaDigits(maxPct.toFixed(2))}% ছাড় দিতে পারবেন`,
        );
      }
    }
  }

  const costTotal = round2(
    lines.reduce((acc, l) => add(acc, l.costTotal), new Decimal(0)),
  );
  const grossProfit = round2(sub(total, costTotal));

  return {
    lines,
    subtotal,
    discount,
    total,
    costTotal,
    grossProfit,
  };
}

export interface AllocatedPayment {
  accountId: string;
  accountName: string;
  recordedAmount: Decimal;
}

export function allocatePaymentTransactions(params: {
  payments: readonly SalePaymentInput[];
  accountsMap: Map<string, { id: string; name: string; type: AccountType; isActive: boolean }>;
  total: Decimal;
}): {
  recorded: AllocatedPayment[];
  tendered: Decimal;
  paid: Decimal;
  due: Decimal;
  change: Decimal;
} {
  // Merge duplicate account rows
  const merged = new Map<string, Decimal>();
  for (const row of params.payments) {
    const amt = round2(row.amount);
    if (amt.lte(0)) continue;
    const acc = params.accountsMap.get(row.accountId);
    if (!acc || !acc.isActive) {
      throw new Error("নির্বাচিত পেমেন্ট অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    const prev = merged.get(row.accountId) ?? new Decimal(0);
    merged.set(row.accountId, round2(add(prev, amt)));
  }

  const entries = Array.from(merged.entries()).map(([accountId, amount]) => {
    const acc = params.accountsMap.get(accountId)!;
    return { accountId, accountName: acc.name, type: acc.type, amount };
  });

  const tendered = round2(
    entries.reduce((acc, e) => add(acc, e.amount), new Decimal(0)),
  );

  if (tendered.lte(params.total)) {
    const paid = tendered;
    const due = round2(sub(params.total, paid));
    return {
      recorded: entries.map((e) => ({
        accountId: e.accountId,
        accountName: e.accountName,
        recordedAmount: e.amount,
      })),
      tendered,
      paid,
      due,
      change: new Decimal(0),
    };
  }

  // tendered > total => return change from CASH account(s) so recorded income === total
  const change = round2(sub(tendered, params.total));
  let remainingChange = change;

  const cashTotal = entries
    .filter((e) => e.type === "CASH")
    .reduce((acc, e) => add(acc, e.amount), new Decimal(0));

  if (cashTotal.lt(change)) {
    throw new Error(
      "নগদ ছাড়া অন্যান্য পেমেন্ট মোট মূল্যের চেয়ে বেশি হতে পারবে না",
    );
  }

  const recorded: AllocatedPayment[] = [];
  for (const e of entries) {
    let net = e.amount;
    if (e.type === "CASH" && remainingChange.gt(0)) {
      const deduct = Decimal.min(net, remainingChange);
      net = round2(sub(net, deduct));
      remainingChange = round2(sub(remainingChange, deduct));
    }
    if (net.gt(0)) {
      recorded.push({
        accountId: e.accountId,
        accountName: e.accountName,
        recordedAmount: net,
      });
    }
  }

  return {
    recorded,
    tendered,
    paid: params.total,
    due: new Decimal(0),
    change,
  };
}

async function generateSaleInvoiceNo(
  tx: Prisma.TransactionClient,
  date: Date,
): Promise<string> {
  const setting = await tx.setting.findFirst({
    select: { invoicePrefix: true },
  });
  const prefixBase = setting?.invoicePrefix?.trim() || "INV";
  const yyyymmdd = formatInTimeZone(date, DHAKA_TZ, "yyyyMMdd");
  const fullPrefix = `${prefixBase}-${yyyymmdd}-`;

  if (typeof tx.$executeRaw === "function") {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${fullPrefix}))`;
  }

  const latest = await tx.sale.findFirst({
    where: { invoiceNo: { startsWith: fullPrefix } },
    orderBy: { invoiceNo: "desc" },
    select: { invoiceNo: true },
  });

  let nextSeq = 1;
  if (latest) {
    const suffix = latest.invoiceNo.slice(fullPrefix.length);
    const parsed = Number.parseInt(suffix, 10);
    if (Number.isFinite(parsed) && parsed >= 1) {
      nextSeq = parsed + 1;
    }
  }

  return `${fullPrefix}${String(nextSeq).padStart(4, "0")}`;
}

export interface CreatedSaleMemoData {
  id: string;
  invoiceNo: string;
  date: string;
  customerName: string;
  customerPhone: string | null;
  customerAddress: string | null;
  cashierName: string;
  subtotal: string;
  discount: string;
  total: string;
  paid: string;
  due: string;
  tendered: string;
  change: string;
  isRevised?: boolean;
  payments: Array<{ accountName: string; amount: string }>;
  items: Array<{
    productName: string;
    productNameBn: string | null;
    unitNameBn: string;
    qty: string;
    unitPrice: string;
    discount: string;
    lineTotal: string;
  }>;
}

export async function createSale(
  input: CreateSaleInput,
  actor: { id: string; name: string; role: Role },
  prismaClient: typeof db = db,
): Promise<CreatedSaleMemoData> {
  const saleDate = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    const [setting, customer] = await Promise.all([
      tx.setting.findFirst({
        select: {
          allowNegativeStock: true,
          invoicePrefix: true,
          cashierMaxDiscountPct: true,
        },
      }),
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
    ]);

    if (!customer || !customer.isActive) {
      throw new Error("কাস্টমার পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const allowNegativeStock = Boolean(setting?.allowNegativeStock);

    // Load products with their units
    const productIds = Array.from(new Set(input.items.map((i) => i.productId)));
    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      include: {
        baseUnit: true,
        productUnits: { include: { unit: true } },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const calcLines: RawSaleLineForCalc[] = input.items.map((item) => {
      const product = productMap.get(item.productId);
      if (!product || !product.isActive) {
        throw new Error("নির্বাচিত প্রোডাক্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
      }
      const pu = product.productUnits.find((u) => u.unitId === item.unitId);
      if (!pu) {
        throw new Error(
          `"${product.nameBn || product.name}" প্রোডাক্টের জন্য এই ইউনিট নির্ধারিত নেই`,
        );
      }
      const basePu = product.productUnits.find(
        (u) => u.unitId === product.baseUnitId,
      );
      const setSalePrice = computeSetUnitSalePrice(
        pu.salePrice,
        basePu?.salePrice,
        pu.factor,
      );

      return {
        productId: product.id,
        unitId: pu.unitId,
        qty: item.qty,
        factor: pu.factor,
        unitPrice: item.unitPrice,
        lineDiscount: item.discount || "0",
        avgCost: product.avgCost,
        unit: pu.unit,
        setSalePrice,
      };
    });

    const computed = computeSaleLines({
      items: calcLines,
      invoiceDiscount: input.discount || "0",
      actorRole: actor.role,
      cashierMaxDiscountPct: setting?.cashierMaxDiscountPct ?? 5,
    });

    // Load accounts for payments
    const accountIds = Array.from(
      new Set(input.payments.map((p) => p.accountId)),
    );
    const accounts =
      accountIds.length > 0
        ? await tx.account.findMany({
            where: { id: { in: accountIds } },
            select: {
              id: true,
              name: true,
              type: true,
              balance: true,
              isActive: true,
            },
          })
        : [];
    const accountsMap = new Map(accounts.map((a) => [a.id, a]));

    const paymentAlloc = allocatePaymentTransactions({
      payments: input.payments,
      accountsMap,
      total: computed.total,
    });

    if (paymentAlloc.due.gt(0) && customer.isWalkIn) {
      throw new Error(
        "সাধারণ ক্রেতার (Walk-in) কাছে বাকি বিক্রি করা যাবে না। অনুগ্রহ করে নির্দিষ্ট কাস্টমার নির্বাচন করুন।",
      );
    }

    // Stock validation & running stock per product
    const runningStock = new Map<string, Decimal>(
      products.map((p) => [p.id, toDec(p.stockQty)]),
    );

    const stockUpdates: Array<{
      productId: string;
      qtyBase: Decimal;
      costPerBase: Decimal;
      balanceAfter: Decimal;
    }> = [];

    for (const line of computed.lines) {
      const product = productMap.get(line.productId)!;
      const curStock = runningStock.get(line.productId)!;
      const nextStock = sub(curStock, line.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );

      if (!allowNegativeStock && nextStock.lt(0)) {
        const availableDisplay = formatStock(
          curStock,
          product.productUnits,
          product.baseUnit,
        );
        throw new Error(
          `"${product.nameBn || product.name}" এর পর্যাপ্ত স্টক নেই (মজুদ আছে: ${availableDisplay})`,
        );
      }

      runningStock.set(line.productId, nextStock);
      stockUpdates.push({
        productId: line.productId,
        qtyBase: line.qtyBase,
        costPerBase: line.costPerBase,
        balanceAfter: nextStock,
      });
    }

    const invoiceNo = await generateSaleInvoiceNo(tx, saleDate);

    // Save Sale
    const sale = await tx.sale.create({
      data: {
        invoiceNo,
        customerId: customer.id,
        date: saleDate,
        subtotal: computed.subtotal.toFixed(2),
        discount: computed.discount.toFixed(2),
        total: computed.total.toFixed(2),
        paid: paymentAlloc.paid.toFixed(2),
        due: paymentAlloc.due.toFixed(2),
        costTotal: computed.costTotal.toFixed(2),
        grossProfit: computed.grossProfit.toFixed(2),
        status: "POSTED",
        note: input.note?.trim() || null,
        createdById: actor.id,
      },
    });

    // Save SaleItems
    await tx.saleItem.createMany({
      data: computed.lines.map((l) => ({
        saleId: sale.id,
        productId: l.productId,
        unitId: l.unitId,
        qty: l.qty.toFixed(3),
        factor: l.factor.toFixed(6),
        qtyBase: l.qtyBase.toFixed(3),
        unitPrice: l.unitPrice.toFixed(2),
        discount: l.discount.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
        costPerBase: l.costPerBase.toFixed(2),
        costTotal: l.costTotal.toFixed(2),
      })),
    });

    // Update Product stockQty (avgCost unchanged) & write SALE StockMovements
    for (const upd of stockUpdates) {
      await tx.product.update({
        where: { id: upd.productId },
        data: { stockQty: upd.balanceAfter.toFixed(3) },
      });

      await tx.stockMovement.create({
        data: {
          productId: upd.productId,
          date: saleDate,
          type: "SALE",
          qtyBase: upd.qtyBase.negated().toFixed(3),
          costPerBase: upd.costPerBase.toFixed(2),
          balanceAfter: upd.balanceAfter.toFixed(3),
          refType: "SALE",
          refId: sale.id,
          note: `বিক্রয় ${invoiceNo}`,
          createdById: actor.id,
        },
      });
    }

    // Record payment Transactions IN & update account balances
    for (const pay of paymentAlloc.recorded) {
      const acc = accountsMap.get(pay.accountId)!;
      const nextAccBalance = round2(add(acc.balance, pay.recordedAmount));
      acc.balance = nextAccBalance as unknown as typeof acc.balance;

      await tx.account.update({
        where: { id: pay.accountId },
        data: { balance: nextAccBalance.toFixed(2) },
      });

      await tx.transaction.create({
        data: {
          accountId: pay.accountId,
          date: saleDate,
          direction: "IN",
          amount: pay.recordedAmount.toFixed(2),
          category: "SALE",
          refType: "SALE",
          refId: sale.id,
          partyType: "CUSTOMER",
          partyId: customer.id,
          note: `বিক্রয় ${invoiceNo}`,
          createdById: actor.id,
        },
      });
    }

    // Update customer balance += due
    if (paymentAlloc.due.gt(0)) {
      const nextCustomerBalance = round2(add(customer.balance, paymentAlloc.due));
      await tx.customer.update({
        where: { id: customer.id },
        data: { balance: nextCustomerBalance.toFixed(2) },
      });
    }

    // Audit log
    await writeAuditLog(tx, {
      userId: actor.id,
      action: "SALE_POST",
      entity: "Sale",
      entityId: sale.id,
      after: {
        invoiceNo,
        customerId: customer.id,
        total: computed.total.toFixed(2),
        paid: paymentAlloc.paid.toFixed(2),
        due: paymentAlloc.due.toFixed(2),
      },
    });

    return {
      id: sale.id,
      invoiceNo,
      date: saleDate.toISOString(),
      customerName: customer.name,
      customerPhone: customer.phone,
      customerAddress: customer.address,
      cashierName: actor.name,
      subtotal: computed.subtotal.toFixed(2),
      discount: computed.discount.toFixed(2),
      total: computed.total.toFixed(2),
      paid: paymentAlloc.paid.toFixed(2),
      due: paymentAlloc.due.toFixed(2),
      tendered: paymentAlloc.tendered.toFixed(2),
      change: paymentAlloc.change.toFixed(2),
      payments: paymentAlloc.recorded.map((p) => ({
        accountName: p.accountName,
        amount: p.recordedAmount.toFixed(2),
      })),
      items: computed.lines.map((l) => {
        const product = productMap.get(l.productId)!;
        const pu = product.productUnits.find((u) => u.unitId === l.unitId)!;
        return {
          productName: product.name,
          productNameBn: product.nameBn,
          unitNameBn: pu.unit.nameBn,
          qty: l.qty.toString(),
          unitPrice: l.unitPrice.toFixed(2),
          discount: l.discount.toFixed(2),
          lineTotal: l.lineTotal.toFixed(2),
        };
      }),
    };
  });
}

export async function cancelSale(
  id: string,
  reason: string,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const trimmedReason = reason.trim();
  if (!trimmedReason) {
    throw new Error("বাতিলের কারণ লিখুন");
  }

  await prismaClient.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id },
      include: {
        returns: { select: { id: true }, take: 1 },
        revisions: { select: { id: true } },
        items: {
          include: {
            product: {
              select: { id: true, stockQty: true, avgCost: true },
            },
          },
        },
      },
    });

    if (!sale) {
      throw new Error("বিক্রয় পাওয়া যায়নি");
    }
    if (sale.status !== "POSTED") {
      throw new Error("শুধুমাত্র পোস্টেড বিক্রয় বাতিল করা যাবে");
    }
    if (sale.returns && sale.returns.length > 0) {
      throw new Error(
        "এই বিক্রয়ের বিপরীতে ফেরত এন্ট্রি থাকায় এটি বাতিল করা যাবে না",
      );
    }

    const runningByProduct = new Map<
      string,
      { stock: Decimal; avgCost: Decimal }
    >();
    for (const item of sale.items) {
      if (!runningByProduct.has(item.productId)) {
        runningByProduct.set(item.productId, {
          stock: toDec(item.product.stockQty),
          avgCost: toDec(item.product.avgCost),
        });
      }
    }

    // Reverse stock back IN at original costPerBase and recompute avgCost
    for (const item of sale.items) {
      const cur = runningByProduct.get(item.productId)!;
      const qtyBase = toDec(item.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(item.costPerBase);

      const { newStock, newAvg } = computeNewWeightedAvg(
        cur.stock,
        cur.avgCost,
        qtyBase,
        costPerBase,
      );

      runningByProduct.set(item.productId, { stock: newStock, avgCost: newAvg });

      await tx.product.update({
        where: { id: item.productId },
        data: {
          stockQty: newStock.toFixed(3),
          avgCost: newAvg.toFixed(2),
        },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          date: new Date(),
          type: "ADJUSTMENT",
          qtyBase: qtyBase.toFixed(3),
          costPerBase: costPerBase.toFixed(2),
          balanceAfter: newStock.toFixed(3),
          refType: "SALE_CANCEL",
          refId: sale.id,
          note: `বিক্রয় বাতিল (${sale.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    // Refund active payment transactions OUT & decrement account balances
    const activeRefType = saleActivePaymentRefType(sale.revisions?.length ?? 0);
    const receivedTxns = await tx.transaction.findMany({
      where: {
        refType: activeRefType,
        refId: sale.id,
        direction: "IN",
        status: "POSTED",
      },
    });

    for (const txn of receivedTxns) {
      const amount = round2(txn.amount);
      const account = await tx.account.findUnique({
        where: { id: txn.accountId },
        select: { id: true, balance: true },
      });
      if (account) {
        const nextBalance = round2(sub(account.balance, amount));
        await tx.account.update({
          where: { id: account.id },
          data: { balance: nextBalance.toFixed(2) },
        });
      }

      await tx.transaction.create({
        data: {
          accountId: txn.accountId,
          date: new Date(),
          direction: "OUT",
          amount: amount.toFixed(2),
          category: "REFUND",
          refType: "SALE_CANCEL",
          refId: sale.id,
          partyType: "CUSTOMER",
          partyId: sale.customerId,
          note: `বিক্রয় বাতিল রিফান্ড (${sale.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    // Reverse customer due balance
    const due = round2(sale.due);
    if (due.gt(0)) {
      const customer = await tx.customer.findUnique({
        where: { id: sale.customerId },
        select: { id: true, balance: true },
      });
      if (customer) {
        const nextCustomerBalance = round2(sub(customer.balance, due));
        await tx.customer.update({
          where: { id: customer.id },
          data: { balance: nextCustomerBalance.toFixed(2) },
        });
      }
    }

    const cancelNote = sale.note
      ? `${sale.note}\nবাতিলের কারণ: ${trimmedReason}`
      : `বাতিলের কারণ: ${trimmedReason}`;

    await tx.sale.update({
      where: { id: sale.id },
      data: {
        status: "CANCELLED",
        note: cancelNote,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "SALE_CANCEL",
      entity: "Sale",
      entityId: sale.id,
      before: { status: "POSTED", invoiceNo: sale.invoiceNo },
      after: { status: "CANCELLED", reason: trimmedReason },
    });
  });
}

/**
 * Amends a POSTED sale inside ONE prisma.$transaction:
 * - Reverses old stock movements (restoring stock & avgCost with refType SALE_AMEND_REVERSAL)
 * - Reverses old initial payment transactions (with refType SALE_AMEND_REVERSAL)
 * - Validates allocated subsequent payments, walk-in due rules, and stock availability
 * - Posts new items, stock movements (refType SALE_AMEND), payment transactions (refType SALE_AMEND_V{n})
 * - Keeps the same invoiceNo and saves a SaleRevision snapshot + AuditLog
 */
export async function editPostedSale(
  input: EditPostedSaleInput,
  actor: { id: string; name: string; role: Role },
  prismaClient: typeof db = db,
): Promise<CreatedSaleMemoData> {
  const trimmedReason = input.reason.trim();
  if (trimmedReason.length < 2) {
    throw new Error("সংশোধনের কারণ লিখুন");
  }

  const now = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: input.id },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
            address: true,
            balance: true,
            isWalkIn: true,
          },
        },
        createdBy: { select: { id: true, name: true } },
        returns: { select: { id: true }, take: 1 },
        revisions: { select: { id: true, version: true } },
        paymentAllocations: {
          where: { transaction: { status: "POSTED" } },
          select: { id: true, amount: true },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                stockQty: true,
                avgCost: true,
              },
            },
            unit: { select: { id: true, nameBn: true } },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!sale) {
      throw new Error("বিক্রয় পাওয়া যায়নি");
    }

    const postedAllocCount = sale.paymentAllocations.length;
    const perm = isSaleEditAllowedForActor(
      {
        status: sale.status,
        createdById: sale.createdById,
        createdAt: sale.createdAt,
        returnCount: sale.returns.length,
        postedAllocationCount: postedAllocCount,
      },
      actor,
      now,
    );
    if (!perm.allowed) {
      throw new Error(perm.reason ?? "এই বিক্রয় এডিট করার অনুমতি নেই");
    }

    const allocatedLater = round2(
      sale.paymentAllocations.reduce(
        (acc, a) => add(acc, a.amount),
        new Decimal(0),
      ),
    );

    if (allocatedLater.gt(0) && input.customerId !== sale.customerId) {
      throw new Error(
        "এই বিক্রয়ে ইতিমধ্যে বাকি আদায় হয়েছে — কাস্টমার পরিবর্তন করা যাবে না",
      );
    }

    const [setting, newCustomer] = await Promise.all([
      tx.setting.findFirst({
        select: { allowNegativeStock: true, cashierMaxDiscountPct: true },
      }),
      tx.customer.findUnique({
        where: { id: input.customerId },
        select: {
          id: true,
          name: true,
          phone: true,
          address: true,
          isWalkIn: true,
          isActive: true,
          balance: true,
        },
      }),
    ]);

    if (!newCustomer || !newCustomer.isActive) {
      throw new Error("নির্বাচিত কাস্টমার পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const allowNegativeStock = Boolean(setting?.allowNegativeStock);
    const cashierMaxDiscountPct = setting?.cashierMaxDiscountPct ?? "5.00";

    // Merge duplicate productId + unitId lines
    const mergedInputs = new Map<
      string,
      {
        productId: string;
        unitId: string;
        qty: Decimal;
        unitPrice: Decimal;
        discount: Decimal;
      }
    >();
    for (const item of input.items) {
      const key = `${item.productId}::${item.unitId}`;
      const existing = mergedInputs.get(key);
      if (existing) {
        existing.qty = add(existing.qty, item.qty);
        existing.unitPrice = round2(item.unitPrice);
        existing.discount = add(existing.discount, item.discount || 0);
      } else {
        mergedInputs.set(key, {
          productId: item.productId,
          unitId: item.unitId,
          qty: toDec(item.qty),
          unitPrice: round2(item.unitPrice),
          discount: round2(item.discount || 0),
        });
      }
    }
    const normalizedItems = Array.from(mergedInputs.values());

    // Fetch all products involved in new lines (and old lines)
    const allProductIds = Array.from(
      new Set([
        ...sale.items.map((i) => i.productId),
        ...normalizedItems.map((i) => i.productId),
      ]),
    );
    const products = await tx.product.findMany({
      where: { id: { in: allProductIds } },
      include: {
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          include: {
            unit: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                dimension: true,
                allowFraction: true,
              },
            },
          },
        },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    for (const item of normalizedItems) {
      const p = productMap.get(item.productId);
      if (!p || !p.isActive) {
        throw new Error("নির্বাচিত প্রোডাক্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
      }
      const pu = p.productUnits.find((u) => u.unitId === item.unitId);
      if (!pu) {
        throw new Error(
          `"${p.nameBn || p.name}" প্রোডাক্টে এই ইউনিট কনফিগার করা নেই`,
        );
      }
    }

    // Fetch accounts for new payments
    const accountIds = Array.from(
      new Set(input.payments.map((p) => p.accountId)),
    );
    const accounts =
      accountIds.length > 0
        ? await tx.account.findMany({
            where: { id: { in: accountIds }, isActive: true },
            select: {
              id: true,
              name: true,
              type: true,
              balance: true,
              isActive: true,
            },
          })
        : [];
    const accountMap = new Map(accounts.map((a) => [a.id, a]));

    // Determine revision version & active old payment transactions
    const prevRevCount = sale.revisions.length;
    const nextVersion = prevRevCount + 1;
    const prevActiveRefType = saleActivePaymentRefType(prevRevCount);
    const nextActiveRefType = saleActivePaymentRefType(nextVersion);

    const oldPaymentTxns = await tx.transaction.findMany({
      where: {
        refType: prevActiveRefType,
        refId: sale.id,
        direction: "IN",
        status: "POSTED",
      },
      include: { account: { select: { id: true, name: true, balance: true } } },
      orderBy: { createdAt: "asc" },
    });

    // Step 1: Reverse old stock in memory & DB with refType SALE_AMEND_REVERSAL
    const runningByProduct = new Map<
      string,
      { stock: Decimal; avgCost: Decimal }
    >();
    for (const p of products) {
      runningByProduct.set(p.id, {
        stock: toDec(p.stockQty),
        avgCost: toDec(p.avgCost),
      });
    }

    for (const oldItem of sale.items) {
      const cur = runningByProduct.get(oldItem.productId)!;
      const qtyBase = toDec(oldItem.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(oldItem.costPerBase);

      const { newStock, newAvg } = computeNewWeightedAvg(
        cur.stock,
        cur.avgCost,
        qtyBase,
        costPerBase,
      );
      runningByProduct.set(oldItem.productId, {
        stock: newStock,
        avgCost: newAvg,
      });

      await tx.stockMovement.create({
        data: {
          productId: oldItem.productId,
          date: now,
          type: "ADJUSTMENT",
          qtyBase: qtyBase.toFixed(3),
          costPerBase: costPerBase.toFixed(2),
          balanceAfter: newStock.toFixed(3),
          refType: "SALE_AMEND_REVERSAL",
          refId: sale.id,
          note: `বিক্রয় সংশোধন #${nextVersion} রিভার্স (${sale.invoiceNo}): ${trimmedReason}`,
          createdById: actor.id,
        },
      });
    }

    // Step 2: Compute new lines using post-reversal avgCost
    const rawLines: RawSaleLineForCalc[] = normalizedItems.map((item) => {
      const p = productMap.get(item.productId)!;
      const pu = p.productUnits.find((u) => u.unitId === item.unitId)!;
      const basePu = p.productUnits.find((u) => u.unitId === p.baseUnitId);
      const setSalePrice = computeSetUnitSalePrice(
        pu.salePrice,
        basePu?.salePrice,
        pu.factor,
      );
      const cur = runningByProduct.get(item.productId)!;
      return {
        productId: item.productId,
        unitId: item.unitId,
        qty: item.qty,
        factor: pu.factor,
        unitPrice: item.unitPrice,
        lineDiscount: item.discount,
        avgCost: cur.avgCost,
        unit: pu.unit,
        setSalePrice,
      };
    });

    const computed = computeSaleLines({
      items: rawLines,
      invoiceDiscount: input.discount || 0,
      actorRole: actor.role,
      cashierMaxDiscountPct,
    });

    // Check against already-received due payments (allocatedLater)
    if (computed.total.lt(allocatedLater)) {
      throw new Error(
        `এই বিক্রয়ে ইতিমধ্যে ৳${allocatedLater.toFixed(2)} বাকি আদায় হয়েছে; নতুন মোট বিল তার চেয়ে কম হতে পারবে না`,
      );
    }

    // Max payable at-sale so paidTotal = initialPaid + allocatedLater <= computed.total
    const maxAtSaleReceivable = round2(sub(computed.total, allocatedLater));
    const paymentAlloc = allocatePaymentTransactions({
      total: maxAtSaleReceivable,
      payments: input.payments,
      accountsMap: accountMap,
    });

    const newPaidTotal = round2(add(paymentAlloc.paid, allocatedLater));
    const newDue = round2(sub(computed.total, newPaidTotal));

    if (newDue.lt(0)) {
      throw new Error(
        "মোট পরিশোধ (আগের বাকি আদায়সহ) নতুন বিলের চেয়ে বেশি হতে পারবে না",
      );
    }
    if (newCustomer.isWalkIn && newDue.gt(0)) {
      throw new Error("সাধারণ ক্রেতার জন্য বাকি বিক্রয় অনুমোদিত নয়");
    }

    // Step 3: Validate stock availability for new lines against post-reversal stock
    if (!allowNegativeStock) {
      const neededByProduct = new Map<string, Decimal>();
      for (const line of computed.lines) {
        neededByProduct.set(
          line.productId,
          add(neededByProduct.get(line.productId) ?? 0, line.qtyBase),
        );
      }
      for (const [productId, needed] of neededByProduct.entries()) {
        const p = productMap.get(productId)!;
        const available = runningByProduct.get(productId)!.stock;
        if (needed.gt(available)) {
          const availableText = formatStock(
            available,
            p.productUnits,
            p.baseUnit,
          );
          const label = p.nameBn || p.name;
          throw new Error(
            `"${label}" এর পর্যাপ্ত স্টক নেই (বর্তমান স্টক: ${availableText})`,
          );
        }
      }
    }

    // Step 4: Apply new stock deductions (refType SALE_AMEND) & persist updated stockQty/avgCost
    const saleDate = input.date
      ? fromZonedTime(`${input.date}T12:00:00.000`, DHAKA_TZ)
      : sale.date;

    for (const line of computed.lines) {
      const cur = runningByProduct.get(line.productId)!;
      const nextStock = sub(cur.stock, line.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      runningByProduct.set(line.productId, {
        stock: nextStock,
        avgCost: cur.avgCost,
      });

      await tx.stockMovement.create({
        data: {
          productId: line.productId,
          date: saleDate,
          type: "SALE",
          qtyBase: line.qtyBase.negated().toFixed(3),
          costPerBase: line.costPerBase.toFixed(2),
          balanceAfter: nextStock.toFixed(3),
          refType: "SALE_AMEND",
          refId: sale.id,
          note: `বিক্রয় সংশোধন #${nextVersion} (${sale.invoiceNo}): ${trimmedReason}`,
          createdById: actor.id,
        },
      });
    }

    for (const [productId, state] of runningByProduct.entries()) {
      await tx.product.update({
        where: { id: productId },
        data: {
          stockQty: state.stock.toFixed(3),
          avgCost: state.avgCost.toFixed(2),
        },
      });
    }

    // Step 5: Reverse old at-sale payment transactions & post new ones
    const accountRunningBal = new Map<string, Decimal>();
    for (const oldTxn of oldPaymentTxns) {
      if (!accountRunningBal.has(oldTxn.accountId)) {
        accountRunningBal.set(oldTxn.accountId, round2(oldTxn.account.balance));
      }
    }
    for (const acc of accounts) {
      if (!accountRunningBal.has(acc.id)) {
        accountRunningBal.set(acc.id, round2(acc.balance));
      }
    }

    for (const oldTxn of oldPaymentTxns) {
      const amt = round2(oldTxn.amount);
      const nextBal = round2(sub(accountRunningBal.get(oldTxn.accountId)!, amt));
      accountRunningBal.set(oldTxn.accountId, nextBal);

      await tx.transaction.create({
        data: {
          accountId: oldTxn.accountId,
          date: now,
          direction: "OUT",
          amount: amt.toFixed(2),
          category: "REFUND",
          status: "POSTED",
          refType: "SALE_AMEND_REVERSAL",
          refId: sale.id,
          partyType: "CUSTOMER",
          partyId: sale.customerId,
          note: `বিক্রয় সংশোধন #${nextVersion} রিভার্স (${sale.invoiceNo}): ${trimmedReason}`,
          createdById: actor.id,
        },
      });
    }

    for (const pay of paymentAlloc.recorded) {
      const nextBal = round2(
        add(accountRunningBal.get(pay.accountId)!, pay.recordedAmount),
      );
      accountRunningBal.set(pay.accountId, nextBal);

      await tx.transaction.create({
        data: {
          accountId: pay.accountId,
          date: saleDate,
          direction: "IN",
          amount: pay.recordedAmount.toFixed(2),
          category: "SALE",
          status: "POSTED",
          refType: nextActiveRefType,
          refId: sale.id,
          partyType: "CUSTOMER",
          partyId: newCustomer.id,
          note: `বিক্রয় সংশোধন #${nextVersion} (${sale.invoiceNo})`,
          createdById: actor.id,
        },
      });
    }

    for (const [accId, bal] of accountRunningBal.entries()) {
      await tx.account.update({
        where: { id: accId },
        data: { balance: bal.toFixed(2) },
      });
    }

    // Step 6: Update customer due balance(s)
    const oldDue = round2(sale.due);
    if (sale.customerId === newCustomer.id) {
      const deltaDue = round2(sub(newDue, oldDue));
      if (!deltaDue.isZero()) {
        const nextCustBal = round2(add(sale.customer.balance, deltaDue));
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { balance: nextCustBal.toFixed(2) },
        });
      }
    } else {
      if (!oldDue.isZero()) {
        const nextOldBal = round2(sub(sale.customer.balance, oldDue));
        await tx.customer.update({
          where: { id: sale.customerId },
          data: { balance: nextOldBal.toFixed(2) },
        });
      }
      if (!newDue.isZero()) {
        const nextNewBal = round2(add(newCustomer.balance, newDue));
        await tx.customer.update({
          where: { id: newCustomer.id },
          data: { balance: nextNewBal.toFixed(2) },
        });
      }
    }

    // Step 7: Snapshot old state & save SaleRevision
    const oldDateYmd = formatInTimeZone(sale.date, DHAKA_TZ, "yyyy-MM-dd");
    const newDateYmd = formatInTimeZone(saleDate, DHAKA_TZ, "yyyy-MM-dd");
    const oldLineSnaps: RevisionLineSnapshot[] = sale.items.map((it) => ({
      productId: it.productId,
      productName: it.product.nameBn || it.product.name,
      unitId: it.unitId,
      unitNameBn: it.unit.nameBn,
      qty: toDec(it.qty).toString(),
      unitPrice: it.unitPrice.toFixed(2),
      discount: it.discount.toFixed(2),
      lineTotal: it.lineTotal.toFixed(2),
    }));
    const newLineSnaps: RevisionLineSnapshot[] = computed.lines.map((l) => {
      const p = productMap.get(l.productId)!;
      const pu = p.productUnits.find((u) => u.unitId === l.unitId)!;
      return {
        productId: l.productId,
        productName: p.nameBn || p.name,
        unitId: l.unitId,
        unitNameBn: pu.unit.nameBn,
        qty: l.qty.toString(),
        unitPrice: l.unitPrice.toFixed(2),
        discount: l.discount.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
      };
    });

    const changes = buildRevisionChanges({
      partyLabel: "কাস্টমার",
      oldPartyName: sale.customer.name,
      newPartyName: newCustomer.name,
      oldDateYmd,
      newDateYmd,
      oldTotal: sale.total.toFixed(2),
      newTotal: computed.total.toFixed(2),
      oldDiscount: sale.discount.toFixed(2),
      newDiscount: computed.discount.toFixed(2),
      oldPaid: sale.paid.toFixed(2),
      newPaid: newPaidTotal.toFixed(2),
      oldLines: oldLineSnaps,
      newLines: newLineSnaps,
    });

    const snapshot: RevisionSnapshotData = {
      partyName: sale.customer.name,
      dateYmd: oldDateYmd,
      subtotal: sale.subtotal.toFixed(2),
      discount: sale.discount.toFixed(2),
      total: sale.total.toFixed(2),
      paid: sale.paid.toFixed(2),
      due: sale.due.toFixed(2),
      note: sale.note,
      payments: oldPaymentTxns.map((t) => ({
        accountName: t.account.name,
        amount: t.amount.toFixed(2),
      })),
      lines: oldLineSnaps,
      changes,
    };

    await tx.saleRevision.create({
      data: {
        saleId: sale.id,
        version: nextVersion,
        reason: trimmedReason,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        editedById: actor.id,
        editedAt: now,
      },
    });

    // Step 8: Replace SaleItems and update Sale header (same invoiceNo!)
    await tx.saleItem.deleteMany({ where: { saleId: sale.id } });
    await tx.sale.update({
      where: { id: sale.id },
      data: {
        customerId: newCustomer.id,
        date: saleDate,
        subtotal: computed.subtotal.toFixed(2),
        discount: computed.discount.toFixed(2),
        total: computed.total.toFixed(2),
        paid: newPaidTotal.toFixed(2),
        due: newDue.toFixed(2),
        costTotal: computed.costTotal.toFixed(2),
        grossProfit: computed.grossProfit.toFixed(2),
        note: input.note?.trim() || null,
        items: {
          create: computed.lines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            qty: l.qty.toFixed(3),
            factor: l.factor.toFixed(6),
            qtyBase: l.qtyBase.toFixed(3),
            unitPrice: l.unitPrice.toFixed(2),
            discount: l.discount.toFixed(2),
            lineTotal: l.lineTotal.toFixed(2),
            costPerBase: l.costPerBase.toFixed(2),
            costTotal: l.costTotal.toFixed(2),
          })),
        },
      },
    });

    await writeAuditLog(tx, {
      userId: actor.id,
      action: "SALE_AMEND",
      entity: "Sale",
      entityId: sale.id,
      before: {
        invoiceNo: sale.invoiceNo,
        customerId: sale.customerId,
        total: sale.total.toFixed(2),
        paid: sale.paid.toFixed(2),
        due: sale.due.toFixed(2),
      },
      after: {
        version: nextVersion,
        reason: trimmedReason,
        customerId: newCustomer.id,
        total: computed.total.toFixed(2),
        paid: newPaidTotal.toFixed(2),
        due: newDue.toFixed(2),
        changes,
      },
    });

    return {
      id: sale.id,
      invoiceNo: sale.invoiceNo,
      date: saleDate.toISOString(),
      customerName: newCustomer.name,
      customerPhone: newCustomer.phone,
      customerAddress: newCustomer.address,
      cashierName: sale.createdBy.name,
      subtotal: computed.subtotal.toFixed(2),
      discount: computed.discount.toFixed(2),
      total: computed.total.toFixed(2),
      paid: newPaidTotal.toFixed(2),
      due: newDue.toFixed(2),
      tendered: paymentAlloc.tendered.toFixed(2),
      change: paymentAlloc.change.toFixed(2),
      isRevised: true,
      payments: paymentAlloc.recorded.map((p) => ({
        accountName: p.accountName,
        amount: p.recordedAmount.toFixed(2),
      })),
      items: computed.lines.map((l) => {
        const product = productMap.get(l.productId)!;
        const pu = product.productUnits.find((u) => u.unitId === l.unitId)!;
        return {
          productName: product.name,
          productNameBn: product.nameBn,
          unitNameBn: pu.unit.nameBn,
          qty: l.qty.toString(),
          unitPrice: l.unitPrice.toFixed(2),
          discount: l.discount.toFixed(2),
          lineTotal: l.lineTotal.toFixed(2),
        };
      }),
    };
  });
}

// ---------------------------------------------------------------------------
// Queries for POS, Sales List, and Sale Detail
// ---------------------------------------------------------------------------

export interface PosProductOption {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  brandName: string | null;
  categoryName: string;
  baseUnitId: string;
  baseUnitNameBn: string;
  stockQty: string;
  minStock: string;
  stockDisplay: string;
  isLowStock: boolean;
  /** Strictly omitted for CASHIER on the server */
  avgCost?: string;
  defaultUnitCost?: string;
  defaultUnitMarginPct?: string | null;
  defaultSalePrice: string | null;
  defaultSaleUnitNameBn: string;
  units: Array<{
    unitId: string;
    name: string;
    nameBn: string;
    factor: string;
    allowFraction: boolean;
    salePrice: string | null;
    computedSalePrice: string | null;
    isDefaultSale: boolean;
  }>;
}

export interface PosCustomerOption {
  id: string;
  name: string;
  phone: string | null;
  isWalkIn: boolean;
  balance: string;
}

export interface PosAccountOption {
  id: string;
  name: string;
  type: AccountType;
}

const POS_PRODUCT_SELECT = {
  id: true,
  sku: true,
  barcode: true,
  name: true,
  nameBn: true,
  baseUnitId: true,
  stockQty: true,
  minStock: true,
  avgCost: true,
  brand: { select: { name: true } },
  category: { select: { name: true } },
  baseUnit: { select: { id: true, nameBn: true, dimension: true } },
  productUnits: {
    select: {
      unitId: true,
      factor: true,
      salePrice: true,
      isDefaultSale: true,
      unit: {
        select: {
          id: true,
          name: true,
          nameBn: true,
          dimension: true,
          allowFraction: true,
        },
      },
    },
    orderBy: { factor: "asc" as const },
  },
} satisfies Prisma.ProductSelect;

type PosProductRow = Prisma.ProductGetPayload<{
  select: typeof POS_PRODUCT_SELECT;
}>;

function mapPosProducts(
  rows: PosProductRow[],
  useBaseAsDefaultSale: boolean,
  includeCost: boolean,
): PosProductOption[] {
  return rows.map((p) => {
    const stockDec = toDec(p.stockQty);
    const minDec = toDec(p.minStock);
    const basePu = p.productUnits.find((u) => u.unitId === p.baseUnitId);
    const defaultSalePu = useBaseAsDefaultSale
      ? (basePu ?? p.productUnits[0])
      : (p.productUnits.find((u) => u.isDefaultSale) ??
        basePu ??
        p.productUnits[0]);

    const units = p.productUnits.map((pu) => {
      const setPrice = computeSetUnitSalePrice(
        pu.salePrice,
        basePu?.salePrice,
        pu.factor,
      );
      return {
        unitId: pu.unitId,
        name: pu.unit.name,
        nameBn: pu.unit.nameBn,
        factor: toDec(pu.factor).toString(),
        allowFraction: pu.unit.allowFraction,
        salePrice: pu.salePrice ? pu.salePrice.toFixed(2) : null,
        computedSalePrice: setPrice ? setPrice.toFixed(2) : null,
        isDefaultSale: pu.unitId === defaultSalePu?.unitId,
      };
    });

    const defaultUnitObj = units.find(
      (u) => u.unitId === defaultSalePu?.unitId,
    );

    const item: PosProductOption = {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      nameBn: p.nameBn,
      brandName: p.brand?.name ?? null,
      categoryName: p.category.name,
      baseUnitId: p.baseUnitId,
      baseUnitNameBn: p.baseUnit.nameBn,
      stockQty: stockDec.toString(),
      minStock: minDec.toString(),
      stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
      isLowStock: stockDec.lte(minDec),
      defaultSalePrice: defaultUnitObj?.computedSalePrice ?? null,
      defaultSaleUnitNameBn: defaultUnitObj?.nameBn ?? p.baseUnit.nameBn,
      units,
    };

    if (includeCost) {
      const avgCostStr = round2(p.avgCost).toFixed(2);
      const defaultFactor = defaultSalePu?.factor ?? 1;
      const defaultUnitCostDec = round2(mul(p.avgCost, defaultFactor));
      const marginDec =
        item.defaultSalePrice !== null
          ? computeProfitPctOverCost(item.defaultSalePrice, defaultUnitCostDec)
          : null;
      item.avgCost = avgCostStr;
      item.defaultUnitCost = defaultUnitCostDec.toFixed(2);
      item.defaultUnitMarginPct = marginDec ? marginDec.toFixed(1) : null;
    }

    return item;
  });
}

export async function searchPosProducts(
  query: string,
  limit = 20,
  actorRole: Role = "CASHIER",
): Promise<PosProductOption[]> {
  return smartSearchProducts(query, {
    mode: "pos",
    activeOnly: true,
    limit,
    actorRole,
  });
}

export async function getPosProductsByIds(
  ids: string[],
  actorRole: Role = "CASHIER",
): Promise<PosProductOption[]> {
  if (ids.length === 0) return [];
  const includeCost = actorRole === "OWNER" || actorRole === "MANAGER";
  const [rows, setting] = await Promise.all([
    db.product.findMany({
      where: { id: { in: ids } },
      select: POS_PRODUCT_SELECT,
    }),
    db.setting.findFirst({ select: { defaultSaleUnitMode: true } }),
  ]);
  return mapPosProducts(
    rows,
    setting?.defaultSaleUnitMode === "BASE_UNIT",
    includeCost,
  );
}

export async function getPosOptions(
  actorRole: Role = "CASHIER",
): Promise<{
  products: PosProductOption[];
  topProductIds: string[];
  customers: PosCustomerOption[];
  accounts: PosAccountOption[];
  allowNegativeStock: boolean;
  cashierMaxDiscountPct: string;
}> {
  const includeCost = actorRole === "OWNER" || actorRole === "MANAGER";
  const [initialProducts, topSoldGroups, customers, accounts, setting] =
    await Promise.all([
      db.product.findMany({
        where: { isActive: true },
        select: POS_PRODUCT_SELECT,
        orderBy: { name: "asc" },
        take: 20,
      }),
      db.saleItem.groupBy({
        by: ["productId"],
        where: { sale: { status: "POSTED" } },
        _count: { id: true },
        orderBy: { _count: { id: "desc" } },
        take: 12,
      }),
      db.customer.findMany({
        where: { isActive: true },
        select: {
          id: true,
          name: true,
          phone: true,
          isWalkIn: true,
          balance: true,
        },
        orderBy: [{ isWalkIn: "desc" }, { name: "asc" }],
      }),
      db.account.findMany({
        where: { isActive: true },
        select: { id: true, name: true, type: true },
        orderBy: { name: "asc" },
      }),
      db.setting.findFirst({
        select: {
          allowNegativeStock: true,
          cashierMaxDiscountPct: true,
          defaultSaleUnitMode: true,
        },
      }),
    ]);

  const initialIds = new Set(initialProducts.map((p) => p.id));
  const missingTopIds = topSoldGroups
    .map((g) => g.productId)
    .filter((id) => !initialIds.has(id));

  const extraTopProducts =
    missingTopIds.length > 0
      ? await db.product.findMany({
          where: { id: { in: missingTopIds }, isActive: true },
          select: POS_PRODUCT_SELECT,
        })
      : [];

  const allLoadedRows = [...initialProducts, ...extraTopProducts];
  const useBaseAsDefaultSale = setting?.defaultSaleUnitMode === "BASE_UNIT";
  const mappedProducts = mapPosProducts(
    allLoadedRows,
    useBaseAsDefaultSale,
    includeCost,
  );

  const activeSet = new Set(mappedProducts.map((p) => p.id));
  const rankedIds = topSoldGroups
    .map((g) => g.productId)
    .filter((id) => activeSet.has(id));

  // Pad up to 12 products with remaining initial active products
  for (const p of mappedProducts) {
    if (rankedIds.length >= 12) break;
    if (!rankedIds.includes(p.id)) {
      rankedIds.push(p.id);
    }
  }

  return {
    products: mappedProducts,
    topProductIds: rankedIds,
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      isWalkIn: c.isWalkIn,
      balance: c.balance.toFixed(2),
    })),
    accounts,
    allowNegativeStock: Boolean(setting?.allowNegativeStock),
    cashierMaxDiscountPct: round2(
      setting?.cashierMaxDiscountPct ?? 5,
    ).toFixed(2),
  };
}

export type SaleReturnStatus = "NONE" | "PARTIAL" | "FULL";

export interface SaleListItem {
  id: string;
  invoiceNo: string;
  date: string;
  customerId: string;
  customerName: string;
  cashierName: string;
  total: string;
  paid: string;
  due: string;
  grossProfit: string | null;
  status: DocStatus;
  returnStatus: SaleReturnStatus;
  canEdit: boolean;
  isRevised: boolean;
}

export interface ListSalesResult {
  items: SaleListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sumTotal: string;
  sumPaid: string;
  sumDue: string;
  sumProfit: string | null;
}

export async function listSales(
  params: {
    range: DateRange;
    customerId?: string;
    cashierId?: string;
    status?: "ALL" | DocStatus;
    search?: string;
    page?: number;
    pageSize?: number;
  },
  actor: { id: string; role: Role },
): Promise<ListSalesResult> {
  const pageSize = params.pageSize ?? SALES_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);
  const isCashier = actor.role === "CASHIER";

  const andConditions: Prisma.SaleWhereInput[] = [
    { date: { gte: params.range.start, lte: params.range.end } },
  ];

  // CASHIER sees ONLY their own sales
  if (isCashier) {
    andConditions.push({ createdById: actor.id });
  } else if (params.cashierId) {
    andConditions.push({ createdById: params.cashierId });
  }

  if (params.customerId) {
    andConditions.push({ customerId: params.customerId });
  }

  if (params.status && params.status !== "ALL") {
    andConditions.push({ status: params.status });
  }

  const search = params.search?.trim();
  if (search) {
    const tokens = tokenizeQuery(search);
    for (const tok of tokens) {
      const variants = digitVariants(tok);
      andConditions.push({
        OR: variants.flatMap((v) => [
          { invoiceNo: { contains: v, mode: "insensitive" } },
          { customer: { name: { contains: v, mode: "insensitive" } } },
          { customer: { phone: { contains: v, mode: "insensitive" } } },
        ]),
      });
    }
  }

  const where: Prisma.SaleWhereInput = { AND: andConditions };
  const sumWhere: Prisma.SaleWhereInput =
    !params.status || params.status === "ALL"
      ? { AND: [...andConditions, { status: { not: "CANCELLED" } }] }
      : where;

  const [totalCount, sumAgg, rows] = await Promise.all([
    db.sale.count({ where }),
    db.sale.aggregate({
      where: sumWhere,
      _sum: { total: true, paid: true, due: true, grossProfit: true },
    }),
    db.sale.findMany({
      where,
      select: {
        id: true,
        invoiceNo: true,
        date: true,
        createdAt: true,
        createdById: true,
        customerId: true,
        total: true,
        paid: true,
        due: true,
        grossProfit: true,
        status: true,
        customer: { select: { name: true } },
        createdBy: { select: { name: true } },
        items: { select: { qtyBase: true } },
        returns: {
          select: {
            items: { select: { qtyBase: true } },
          },
        },
        paymentAllocations: {
          where: { transaction: { status: "POSTED" } },
          select: { id: true },
        },
        _count: { select: { revisions: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const now = new Date();

  return {
    items: rows.map((s) => {
      const totalSoldBase = s.items.reduce(
        (acc, it) => add(acc, it.qtyBase),
        new Decimal(0),
      );
      const totalReturnedBase = s.returns.reduce(
        (acc, ret) =>
          ret.items.reduce((inner, ri) => add(inner, ri.qtyBase), acc),
        new Decimal(0),
      );
      let returnStatus: SaleReturnStatus = "NONE";
      if (totalReturnedBase.gt(0)) {
        returnStatus =
          totalSoldBase.gt(0) && totalReturnedBase.gte(totalSoldBase)
            ? "FULL"
            : "PARTIAL";
      }

      const editPerm = isSaleEditAllowedForActor(
        {
          status: s.status,
          createdById: s.createdById,
          createdAt: s.createdAt,
          returnCount: s.returns.length,
          postedAllocationCount: s.paymentAllocations.length,
        },
        actor,
        now,
      );

      return {
        id: s.id,
        invoiceNo: s.invoiceNo,
        date: s.date.toISOString(),
        customerId: s.customerId,
        customerName: s.customer.name,
        cashierName: s.createdBy.name,
        total: s.total.toFixed(2),
        paid: s.paid.toFixed(2),
        due: s.due.toFixed(2),
        grossProfit: isCashier ? null : s.grossProfit.toFixed(2),
        status: s.status,
        returnStatus,
        canEdit: editPerm.allowed,
        isRevised: s._count.revisions > 0,
      };
    }),
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    sumTotal: round2(sumAgg._sum.total ?? 0).toFixed(2),
    sumPaid: round2(sumAgg._sum.paid ?? 0).toFixed(2),
    sumDue: round2(sumAgg._sum.due ?? 0).toFixed(2),
    sumProfit: isCashier
      ? null
      : round2(sumAgg._sum.grossProfit ?? 0).toFixed(2),
  };
}

export interface SaleDetailData {
  id: string;
  invoiceNo: string;
  date: string;
  dateYmd: string;
  customerId: string;
  customerName: string;
  customerPhone: string | null;
  customerAddress: string | null;
  cashierId: string;
  cashierName: string;
  subtotal: string;
  discount: string;
  total: string;
  paid: string;
  due: string;
  allocatedLater: string;
  costTotal: string | null;
  grossProfit: string | null;
  status: DocStatus;
  returnStatus: SaleReturnStatus;
  canReturn: boolean;
  canEdit: boolean;
  editBlockedReason: string | null;
  isRevised: boolean;
  note: string | null;
  payments: Array<{ accountId: string; accountName: string; amount: string }>;
  revisions: RevisionHistoryEntry[];
  returns: SaleReturnSlipData[];
  items: Array<{
    id: string;
    productId: string;
    productName: string;
    productNameBn: string | null;
    productSku: string;
    baseUnitNameBn: string;
    unitId: string;
    unitNameBn: string;
    qty: string;
    qtyBase: string;
    unitPrice: string;
    discount: string;
    lineTotal: string;
    costPerBase: string | null;
    costTotal: string | null;
  }>;
}

export async function getSaleDetail(
  id: string,
  actor: { id: string; role: Role },
): Promise<SaleDetailData | "FORBIDDEN" | null> {
  const sale = await db.sale.findUnique({
    where: { id },
    include: {
      customer: true,
      createdBy: { select: { id: true, name: true } },
      paymentAllocations: {
        where: { transaction: { status: "POSTED" } },
        select: { id: true, amount: true },
      },
      revisions: {
        include: {
          editedBy: { select: { name: true } },
        },
        orderBy: { version: "desc" },
      },
      items: {
        include: {
          product: {
            select: {
              id: true,
              name: true,
              nameBn: true,
              sku: true,
              baseUnit: { select: { nameBn: true } },
            },
          },
          unit: { select: { nameBn: true } },
          returnItems: { select: { qty: true, qtyBase: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      returns: {
        include: {
          createdBy: { select: { name: true } },
          items: {
            include: {
              saleItem: {
                include: {
                  product: { select: { name: true, nameBn: true } },
                  unit: { select: { nameBn: true } },
                },
              },
            },
            orderBy: { createdAt: "asc" },
          },
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      },
    },
  });

  if (!sale) return null;

  const isCashier = actor.role === "CASHIER";
  if (isCashier && sale.createdById !== actor.id) {
    return "FORBIDDEN";
  }

  const returnIds = sale.returns.map((r) => r.id);
  const activePayRefType = saleActivePaymentRefType(sale.revisions.length);
  const [paymentTxns, refundTxns] = await Promise.all([
    db.transaction.findMany({
      where: {
        refType: activePayRefType,
        refId: sale.id,
        direction: "IN",
        status: "POSTED",
      },
      include: { account: { select: { name: true } } },
      orderBy: { createdAt: "asc" },
    }),
    returnIds.length > 0
      ? db.transaction.findMany({
          where: {
            refType: "SALE_RETURN",
            refId: { in: returnIds },
            direction: "OUT",
            status: "POSTED",
          },
          include: { account: { select: { name: true } } },
        })
      : [],
  ]);

  const refundAccountByReturnId = new Map(
    refundTxns.map((t) => [t.refId ?? "", t.account.name]),
  );

  const totalSoldBase = sale.items.reduce(
    (acc, it) => add(acc, it.qtyBase),
    new Decimal(0),
  );
  const totalReturnedBase = sale.items.reduce(
    (acc, it) =>
      it.returnItems.reduce((inner, ri) => add(inner, ri.qtyBase), acc),
    new Decimal(0),
  );

  let returnStatus: SaleReturnStatus = "NONE";
  if (totalReturnedBase.gt(0)) {
    returnStatus =
      totalSoldBase.gt(0) && totalReturnedBase.gte(totalSoldBase)
        ? "FULL"
        : "PARTIAL";
  }

  const hasReturnableQty = sale.items.some((it) => {
    const retQty = it.returnItems.reduce(
      (acc, r) => add(acc, r.qty),
      new Decimal(0),
    );
    return toDec(it.qty).gt(retQty);
  });

  const canReturn =
    hasReturnableQty && isSaleReturnAllowedForActor(sale, actor).allowed;

  const editPerm = isSaleEditAllowedForActor(
    {
      status: sale.status,
      createdById: sale.createdById,
      createdAt: sale.createdAt,
      returnCount: sale.returns.length,
      postedAllocationCount: sale.paymentAllocations.length,
    },
    actor,
  );

  const allocatedLater = round2(
    sale.paymentAllocations.reduce(
      (acc, a) => add(acc, a.amount),
      new Decimal(0),
    ),
  );

  const revisions: RevisionHistoryEntry[] = sale.revisions.map((r) => ({
    id: r.id,
    version: r.version,
    reason: r.reason,
    editedByName: r.editedBy.name,
    editedAt: r.editedAt.toISOString(),
    snapshot: r.snapshot as unknown as RevisionSnapshotData,
  }));

  const returnSlips: SaleReturnSlipData[] = sale.returns.map((ret) => {
    const accName = refundAccountByReturnId.get(ret.id) ?? null;
    const isCash = Boolean(accName) || Boolean(ret.note?.startsWith("নগদ ফেরত"));
    return {
      id: ret.id,
      saleId: sale.id,
      saleInvoiceNo: sale.invoiceNo,
      date: ret.date.toISOString(),
      customerName: sale.customer.name,
      customerPhone: sale.customer.phone,
      customerAddress: sale.customer.address,
      refundMethod: isCash ? "CASH_REFUND" : "REDUCE_DUE",
      accountName: accName,
      total: ret.total.toFixed(2),
      costTotal: isCashier ? null : ret.costTotal.toFixed(2),
      note: ret.note,
      createdByName: ret.createdBy.name,
      items: ret.items.map((ri) => ({
        productName: ri.saleItem.product.name,
        productNameBn: ri.saleItem.product.nameBn,
        unitNameBn: ri.saleItem.unit.nameBn,
        qty: toDec(ri.qty).toString(),
        amount: ri.amount.toFixed(2),
      })),
    };
  });

  return {
    id: sale.id,
    invoiceNo: sale.invoiceNo,
    date: sale.date.toISOString(),
    dateYmd: formatInTimeZone(sale.date, DHAKA_TZ, "yyyy-MM-dd"),
    customerId: sale.customerId,
    customerName: sale.customer.name,
    customerPhone: sale.customer.phone,
    customerAddress: sale.customer.address,
    cashierId: sale.createdBy.id,
    cashierName: sale.createdBy.name,
    subtotal: sale.subtotal.toFixed(2),
    discount: sale.discount.toFixed(2),
    total: sale.total.toFixed(2),
    paid: sale.paid.toFixed(2),
    due: sale.due.toFixed(2),
    allocatedLater: allocatedLater.toFixed(2),
    costTotal: isCashier ? null : sale.costTotal.toFixed(2),
    grossProfit: isCashier ? null : sale.grossProfit.toFixed(2),
    status: sale.status,
    returnStatus,
    canReturn,
    canEdit: editPerm.allowed,
    editBlockedReason: editPerm.allowed ? null : (editPerm.reason ?? null),
    isRevised: revisions.length > 0,
    note: sale.note,
    payments: paymentTxns.map((t) => ({
      accountId: t.accountId,
      accountName: t.account.name,
      amount: t.amount.toFixed(2),
    })),
    revisions,
    returns: returnSlips,
    items: sale.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.product.name,
      productNameBn: item.product.nameBn,
      productSku: item.product.sku,
      baseUnitNameBn: item.product.baseUnit.nameBn,
      unitId: item.unitId,
      unitNameBn: item.unit.nameBn,
      qty: toDec(item.qty).toString(),
      qtyBase: toDec(item.qtyBase).toString(),
      unitPrice: item.unitPrice.toFixed(2),
      discount: item.discount.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
      costPerBase: isCashier ? null : item.costPerBase.toFixed(2),
      costTotal: isCashier ? null : item.costTotal.toFixed(2),
    })),
  };
}
