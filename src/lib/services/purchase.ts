import Decimal from "decimal.js";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { DocStatus, Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow, type DateRange } from "@/lib/dates";
import {
  add,
  div,
  formatBDTBn,
  mul,
  round2,
  sub,
  toDec,
  type DecimalInput,
} from "@/lib/money";
import {
  buildRevisionChanges,
  type RevisionHistoryEntry,
  type RevisionLineSnapshot,
  type RevisionPriceChange,
  type RevisionSnapshotData,
} from "@/lib/revision-utils";
import { digitVariants, tokenizeQuery } from "@/lib/search-utils";
import { writeAuditLog } from "@/lib/services/audit";
import {
  formatStock,
  toBase,
  validateQty,
  type QtyUnitLike,
} from "@/lib/units-core";
import type {
  EditPostedPurchaseInput,
  PurchaseInput,
  PurchaseItemInput,
  SalePriceUpdateInput,
} from "@/lib/validations/purchase";

export const PURCHASES_PAGE_SIZE = 25;
export const SALE_PRICE_AUDIT_ACTION = "বিক্রয় মূল্য পরিবর্তন";

export function purchaseActivePaymentRefType(revisionCount: number): string {
  return revisionCount <= 0 ? "PURCHASE" : `PURCHASE_AMEND_V${revisionCount}`;
}

export interface RawPurchaseLineForCalc {
  productId: string;
  unitId: string;
  qty: DecimalInput;
  factor: DecimalInput;
  unitPrice: DecimalInput;
  unit: QtyUnitLike;
}

export interface ComputedPurchaseLine {
  productId: string;
  unitId: string;
  qty: Decimal;
  factor: Decimal;
  qtyBase: Decimal;
  unitPrice: Decimal;
  lineTotal: Decimal;
  netLineValue: Decimal;
  costPerBase: Decimal;
}

export interface ComputedPurchaseSummary {
  lines: ComputedPurchaseLine[];
  subtotal: Decimal;
  discount: Decimal;
  transportCost: Decimal;
  total: Decimal;
}

/**
 * Pure calculation for purchase lines:
 * - validates qty per unit (rejects fractions on allowFraction = false)
 * - spreads discount & transportCost across lines proportionally by lineTotal
 * - computes costPerBase = netLineValue / qtyBase
 */
export function computePurchaseLines(params: {
  items: readonly RawPurchaseLineForCalc[];
  discount: DecimalInput;
  transportCost: DecimalInput;
}): ComputedPurchaseSummary {
  if (params.items.length === 0) {
    throw new Error("কমপক্ষে একটি প্রোডাক্ট যোগ করুন");
  }

  const discount = round2(params.discount || 0);
  const transportCost = round2(params.transportCost || 0);

  if (discount.lt(0)) {
    throw new Error("ছাড় নেগেটিভ হতে পারবে না");
  }
  if (transportCost.lt(0)) {
    throw new Error("পরিবহন খরচ নেগেটিভ হতে পারবে না");
  }

  const prelim = params.items.map((item) => {
    const qty = validateQty(item.qty, item.unit);
    const factor = toDec(item.factor).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
    if (!factor.isFinite() || factor.lte(0)) {
      throw new Error("ইউনিট ফ্যাক্টর শূন্যের বেশি হতে হবে");
    }
    const unitPrice = round2(item.unitPrice);
    if (unitPrice.lt(0)) {
      throw new Error("দর নেগেটিভ হতে পারবে না");
    }
    const qtyBase = toBase(qty, factor).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );
    const lineTotal = round2(mul(qty, unitPrice));
    return {
      productId: item.productId,
      unitId: item.unitId,
      qty,
      factor,
      qtyBase,
      unitPrice,
      lineTotal,
    };
  });

  const subtotal = round2(
    prelim.reduce((acc, l) => add(acc, l.lineTotal), new Decimal(0)),
  );

  if (discount.gt(subtotal)) {
    throw new Error("ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না");
  }

  const total = round2(add(sub(subtotal, discount), transportCost));

  let allocatedDiscount = new Decimal(0);
  let allocatedTransport = new Decimal(0);

  const lines: ComputedPurchaseLine[] = prelim.map((l, idx) => {
    const isLast = idx === prelim.length - 1;
    let discountShare = new Decimal(0);
    let transportShare = new Decimal(0);

    if (subtotal.gt(0)) {
      if (isLast) {
        discountShare = sub(discount, allocatedDiscount);
        transportShare = sub(transportCost, allocatedTransport);
      } else {
        const weight = div(l.lineTotal, subtotal);
        discountShare = round2(mul(discount, weight));
        transportShare = round2(mul(transportCost, weight));
        allocatedDiscount = add(allocatedDiscount, discountShare);
        allocatedTransport = add(allocatedTransport, transportShare);
      }
    } else if (isLast && transportCost.gt(0)) {
      transportShare = transportCost;
    }

    const netLineValue = round2(
      add(sub(l.lineTotal, discountShare), transportShare),
    );
    const costPerBase = l.qtyBase.gt(0)
      ? round2(div(netLineValue, l.qtyBase))
      : new Decimal(0);

    return {
      ...l,
      netLineValue,
      costPerBase,
    };
  });

  return {
    lines,
    subtotal,
    discount,
    transportCost,
    total,
  };
}

export function computeNewWeightedAvg(
  oldStock: DecimalInput,
  oldAvg: DecimalInput,
  addedQtyBase: DecimalInput,
  costPerBase: DecimalInput,
): { newStock: Decimal; newAvg: Decimal } {
  const oldQty = toDec(oldStock);
  const oldCost = toDec(oldAvg);
  const addQty = toDec(addedQtyBase);
  const addCost = toDec(costPerBase);

  const newStock = add(oldQty, addQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

  if (oldQty.lte(0) || newStock.lte(0)) {
    return { newStock, newAvg: round2(addCost) };
  }

  const totalValue = add(mul(oldQty, oldCost), mul(addQty, addCost));
  const newAvg = round2(div(totalValue, newStock));
  return { newStock, newAvg };
}

export function computeReversedWeightedAvg(
  currentStock: DecimalInput,
  currentAvg: DecimalInput,
  removedQtyBase: DecimalInput,
  removedCostPerBase: DecimalInput,
): { newStock: Decimal; newAvg: Decimal } | null {
  const curQty = toDec(currentStock);
  const curCost = toDec(currentAvg);
  const remQty = toDec(removedQtyBase);
  const remCost = toDec(removedCostPerBase);

  const newStock = sub(curQty, remQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  if (newStock.lt(0)) {
    return null;
  }
  if (newStock.isZero()) {
    return { newStock: new Decimal(0), newAvg: new Decimal(0) };
  }

  const remainingValue = sub(mul(curQty, curCost), mul(remQty, remCost));
  const newAvg = remainingValue.lte(0)
    ? new Decimal(0)
    : round2(div(remainingValue, newStock));
  return { newStock, newAvg };
}

export function mergeDuplicatePurchaseItems(
  items: readonly PurchaseItemInput[],
): PurchaseItemInput[] {
  const merged = new Map<string, PurchaseItemInput>();
  for (const item of items) {
    const key = `${item.productId}::${item.unitId}`;
    const existing = merged.get(key);
    if (existing) {
      merged.set(key, {
        ...existing,
        qty: add(existing.qty, item.qty).toString(),
        unitPrice: item.unitPrice,
      });
    } else {
      merged.set(key, { ...item });
    }
  }
  return Array.from(merged.values());
}

function parseDhakaPurchaseDate(ymd: string): Date {
  // Store noon Dhaka time for a YYYY-MM-DD date so it unambiguously falls inside that Dhaka day
  return fromZonedTime(`${ymd}T12:00:00.000`, DHAKA_TZ);
}

async function generatePurchaseInvoiceNo(
  tx: Prisma.TransactionClient,
  date: Date,
): Promise<string> {
  const setting = await tx.setting.findFirst({
    select: { purchasePrefix: true },
  });
  const prefixBase = setting?.purchasePrefix?.trim() || "PUR";
  const yyyymm = formatInTimeZone(date, DHAKA_TZ, "yyyyMM");
  const fullPrefix = `${prefixBase}-${yyyymm}-`;

  if (typeof tx.$executeRaw === "function") {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${fullPrefix}))`;
  }

  const latest = await tx.purchase.findFirst({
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

async function resolveAndComputeLines(
  tx: Prisma.TransactionClient,
  rawItems: readonly PurchaseItemInput[],
  discountInput: string,
  transportInput: string,
) {
  const mergedItems = mergeDuplicatePurchaseItems(rawItems);
  const productIds = Array.from(new Set(mergedItems.map((i) => i.productId)));

  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    include: {
      baseUnit: true,
      productUnits: { include: { unit: true } },
    },
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  const calcItems: RawPurchaseLineForCalc[] = mergedItems.map((item) => {
    const product = productMap.get(item.productId);
    if (!product) {
      throw new Error("নির্বাচিত প্রোডাক্ট পাওয়া যায়নি");
    }
    const pu = product.productUnits.find((u) => u.unitId === item.unitId);
    if (!pu) {
      throw new Error(
        `"${product.nameBn || product.name}" প্রোডাক্টের জন্য এই ইউনিট নির্ধারিত নেই`,
      );
    }

    return {
      productId: product.id,
      unitId: pu.unitId,
      qty: item.qty,
      factor: pu.factor,
      unitPrice: item.unitPrice,
      unit: pu.unit,
    };
  });

  return computePurchaseLines({
    items: calcItems,
    discount: discountInput || "0",
    transportCost: transportInput || "0",
  });
}

/**
 * Updates ProductUnit.purchasePrice (for purchased units) and ProductUnit.salePrice
 * (only for sale prices that actually changed) inside an active posting/amend transaction.
 * Writes a "বিক্রয় মূল্য পরিবর্তন" audit log entry for every changed sale price.
 */
async function applyPurchasePriceUpdates(
  tx: Prisma.TransactionClient,
  params: {
    purchaseId: string;
    invoiceNo: string;
    purchasedLines: readonly {
      productId: string;
      unitId: string;
      unitPrice: DecimalInput;
    }[];
    salePriceUpdates?: readonly SalePriceUpdateInput[];
    actorId: string;
  },
): Promise<RevisionPriceChange[]> {
  if (!tx.productUnit || typeof tx.productUnit.findMany !== "function") {
    return [];
  }

  // Deduplicate purchasePrice updates by productId::unitId (last line wins)
  const purchasePriceMap = new Map<string, { productId: string; unitId: string; price: string }>();
  for (const line of params.purchasedLines) {
    const price = round2(line.unitPrice).toFixed(2);
    purchasePriceMap.set(`${line.productId}::${line.unitId}`, {
      productId: line.productId,
      unitId: line.unitId,
      price,
    });
  }

  // Deduplicate salePrice updates by productId::unitId (ignore empty strings)
  const salePriceMap = new Map<string, { productId: string; unitId: string; price: string }>();
  for (const upd of params.salePriceUpdates ?? []) {
    const raw = upd.salePrice?.trim() ?? "";
    if (!raw) continue;
    const price = round2(raw).toFixed(2);
    salePriceMap.set(`${upd.productId}::${upd.unitId}`, {
      productId: upd.productId,
      unitId: upd.unitId,
      price,
    });
  }

  const touchedProductIds = Array.from(
    new Set([
      ...Array.from(purchasePriceMap.values()).map((x) => x.productId),
      ...Array.from(salePriceMap.values()).map((x) => x.productId),
    ]),
  );
  if (touchedProductIds.length === 0) return [];

  const existingUnits = await tx.productUnit.findMany({
    where: { productId: { in: touchedProductIds } },
    select: {
      id: true,
      productId: true,
      unitId: true,
      purchasePrice: true,
      salePrice: true,
      product: { select: { name: true, nameBn: true } },
      unit: { select: { nameBn: true } },
    },
  });

  const existingByKey = new Map(
    existingUnits.map((pu) => [`${pu.productId}::${pu.unitId}`, pu]),
  );

  const allKeys = Array.from(
    new Set([...purchasePriceMap.keys(), ...salePriceMap.keys()]),
  );

  const priceChanges: RevisionPriceChange[] = [];

  for (const key of allKeys) {
    const pu = existingByKey.get(key);
    if (!pu) continue;

    const nextPurchase = purchasePriceMap.get(key)?.price;
    const oldPurchase = pu.purchasePrice
      ? round2(pu.purchasePrice).toFixed(2)
      : null;
    const purchaseChanged =
      nextPurchase !== undefined && nextPurchase !== oldPurchase;

    const nextSale = salePriceMap.get(key)?.price;
    const oldSale = pu.salePrice ? round2(pu.salePrice).toFixed(2) : null;
    const saleChanged = nextSale !== undefined && nextSale !== oldSale;

    if (!purchaseChanged && !saleChanged) continue;

    const updateData: { purchasePrice?: string; salePrice?: string } = {};
    if (purchaseChanged) updateData.purchasePrice = nextPurchase;
    if (saleChanged) updateData.salePrice = nextSale;

    await tx.productUnit.update({
      where: { id: pu.id },
      data: updateData,
    });

    if (saleChanged) {
      const productName = pu.product.nameBn || pu.product.name;
      const unitNameBn = pu.unit.nameBn;

      priceChanges.push({
        productId: pu.productId,
        productName,
        unitId: pu.unitId,
        unitNameBn,
        oldPrice: oldSale,
        newPrice: nextSale,
      });

      await writeAuditLog(tx, {
        userId: params.actorId,
        action: SALE_PRICE_AUDIT_ACTION,
        entity: "Product",
        entityId: pu.productId,
        before: {
          productId: pu.productId,
          productName,
          unitId: pu.unitId,
          unitNameBn,
          salePrice: oldSale,
        },
        after: {
          productId: pu.productId,
          productName,
          unitId: pu.unitId,
          unitNameBn,
          salePrice: nextSale,
          source: "PURCHASE",
          sourceLabel: `ক্রয় ${params.invoiceNo}`,
          purchaseId: params.purchaseId,
          invoiceNo: params.invoiceNo,
        },
      });
    }
  }

  return priceChanges;
}

async function applyPostingEffects(
  tx: Prisma.TransactionClient,
  params: {
    purchaseId: string;
    invoiceNo: string;
    supplierId: string;
    date: Date;
    paid: Decimal;
    due: Decimal;
    accountId: string | null;
    lines: readonly {
      productId: string;
      unitId?: string;
      unitPrice?: DecimalInput;
      qtyBase: DecimalInput;
      costPerBase: DecimalInput;
    }[];
    salePriceUpdates?: readonly SalePriceUpdateInput[];
    actorId: string;
  },
) {
  const productIds = Array.from(new Set(params.lines.map((l) => l.productId)));
  const products = await tx.product.findMany({
    where: { id: { in: productIds } },
    select: { id: true, stockQty: true, avgCost: true },
  });

  const runningByProduct = new Map<
    string,
    { stock: Decimal; avgCost: Decimal }
  >(
    products.map((p) => [
      p.id,
      { stock: toDec(p.stockQty), avgCost: toDec(p.avgCost) },
    ]),
  );

  for (const line of params.lines) {
    const current = runningByProduct.get(line.productId);
    if (!current) {
      throw new Error("প্রোডাক্ট পাওয়া যায়নি");
    }

    const qtyBase = toDec(line.qtyBase).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );
    const costPerBase = round2(line.costPerBase);

    const { newStock, newAvg } = computeNewWeightedAvg(
      current.stock,
      current.avgCost,
      qtyBase,
      costPerBase,
    );

    runningByProduct.set(line.productId, { stock: newStock, avgCost: newAvg });

    await tx.product.update({
      where: { id: line.productId },
      data: {
        stockQty: newStock.toFixed(3),
        avgCost: newAvg.toFixed(2),
      },
    });

    await tx.stockMovement.create({
      data: {
        productId: line.productId,
        date: params.date,
        type: "PURCHASE",
        qtyBase: qtyBase.toFixed(3),
        costPerBase: costPerBase.toFixed(2),
        balanceAfter: newStock.toFixed(3),
        refType: "PURCHASE",
        refId: params.purchaseId,
        note: `ক্রয় ${params.invoiceNo}`,
        createdById: params.actorId,
      },
    });
  }

  if (params.paid.gt(0)) {
    if (!params.accountId) {
      throw new Error("পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
    }
    const account = await tx.account.findUnique({
      where: { id: params.accountId },
      select: { id: true, balance: true, isActive: true },
    });
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const nextAccountBalance = round2(sub(account.balance, params.paid));
    await tx.account.update({
      where: { id: account.id },
      data: { balance: nextAccountBalance.toFixed(2) },
    });

    await tx.transaction.create({
      data: {
        accountId: account.id,
        date: params.date,
        direction: "OUT",
        amount: params.paid.toFixed(2),
        category: "PURCHASE",
        refType: "PURCHASE",
        refId: params.purchaseId,
        partyType: "SUPPLIER",
        partyId: params.supplierId,
        note: `ক্রয় ${params.invoiceNo}`,
        createdById: params.actorId,
      },
    });
  }

  if (params.due.gt(0)) {
    const supplier = await tx.supplier.findUnique({
      where: { id: params.supplierId },
      select: { id: true, balance: true },
    });
    if (!supplier) {
      throw new Error("সাপ্লায়ার পাওয়া যায়নি");
    }
    const nextSupplierBalance = round2(add(supplier.balance, params.due));
    await tx.supplier.update({
      where: { id: supplier.id },
      data: { balance: nextSupplierBalance.toFixed(2) },
    });
  }

  // Update ProductUnit.purchasePrice (for purchased units) and any changed salePrice
  const purchasedLinesWithPrice = params.lines
    .filter(
      (l): l is typeof l & { unitId: string; unitPrice: DecimalInput } =>
        Boolean(l.unitId) && l.unitPrice !== undefined,
    )
    .map((l) => ({
      productId: l.productId,
      unitId: l.unitId,
      unitPrice: l.unitPrice,
    }));

  await applyPurchasePriceUpdates(tx, {
    purchaseId: params.purchaseId,
    invoiceNo: params.invoiceNo,
    purchasedLines: purchasedLinesWithPrice,
    salePriceUpdates: params.salePriceUpdates,
    actorId: params.actorId,
  });
}

export async function createPurchase(
  input: PurchaseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string; invoiceNo: string; status: DocStatus }> {
  const purchaseDate = parseDhakaPurchaseDate(input.date);
  const paid = round2(input.paid || "0");
  const accountId = input.accountId?.trim() || null;

  return prismaClient.$transaction(async (tx) => {
    const supplier = await tx.supplier.findUnique({
      where: { id: input.supplierId },
      select: { id: true, isActive: true },
    });
    if (!supplier) {
      throw new Error("সাপ্লায়ার পাওয়া যায়নি");
    }

    const computed = await resolveAndComputeLines(
      tx,
      input.items,
      input.discount || "0",
      input.transportCost || "0",
    );

    if (paid.gt(computed.total)) {
      throw new Error("পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না");
    }
    if (paid.gt(0) && !accountId) {
      throw new Error("পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
    }

    const due = round2(sub(computed.total, paid));
    const invoiceNo = await generatePurchaseInvoiceNo(tx, purchaseDate);

    const purchase = await tx.purchase.create({
      data: {
        invoiceNo,
        supplierMemoNo: input.supplierMemoNo?.trim() || null,
        supplierId: input.supplierId,
        accountId: paid.gt(0) ? accountId : null,
        date: purchaseDate,
        subtotal: computed.subtotal.toFixed(2),
        discount: computed.discount.toFixed(2),
        transportCost: computed.transportCost.toFixed(2),
        total: computed.total.toFixed(2),
        paid: paid.toFixed(2),
        due: due.toFixed(2),
        status: input.status,
        note: input.note?.trim() || null,
        createdById: actorId,
      },
    });

    await tx.purchaseItem.createMany({
      data: computed.lines.map((l) => ({
        purchaseId: purchase.id,
        productId: l.productId,
        unitId: l.unitId,
        qty: l.qty.toFixed(3),
        factor: l.factor.toFixed(6),
        qtyBase: l.qtyBase.toFixed(3),
        unitPrice: l.unitPrice.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
        costPerBase: l.costPerBase.toFixed(2),
      })),
    });

    if (input.status === "POSTED") {
      await applyPostingEffects(tx, {
        purchaseId: purchase.id,
        invoiceNo: purchase.invoiceNo,
        supplierId: purchase.supplierId,
        date: purchaseDate,
        paid,
        due,
        accountId,
        lines: computed.lines,
        salePriceUpdates: input.salePriceUpdates,
        actorId,
      });
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: input.status === "POSTED" ? "PURCHASE_POST" : "PURCHASE_DRAFT",
      entity: "Purchase",
      entityId: purchase.id,
      after: {
        invoiceNo: purchase.invoiceNo,
        supplierId: purchase.supplierId,
        total: computed.total.toFixed(2),
        paid: paid.toFixed(2),
        due: due.toFixed(2),
        status: input.status,
      },
    });

    return {
      id: purchase.id,
      invoiceNo: purchase.invoiceNo,
      status: purchase.status,
    };
  });
}

export async function updateDraftPurchase(
  id: string,
  input: PurchaseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string; invoiceNo: string; status: DocStatus }> {
  const purchaseDate = parseDhakaPurchaseDate(input.date);
  const paid = round2(input.paid || "0");
  const accountId = input.accountId?.trim() || null;

  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.purchase.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("ক্রয় পাওয়া যায়নি");
    }
    if (existing.status !== "DRAFT") {
      throw new Error("শুধুমাত্র খসড়া (DRAFT) ক্রয় সম্পাদনা করা যাবে");
    }

    const computed = await resolveAndComputeLines(
      tx,
      input.items,
      input.discount || "0",
      input.transportCost || "0",
    );

    if (paid.gt(computed.total)) {
      throw new Error("পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না");
    }
    if (paid.gt(0) && !accountId) {
      throw new Error("পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
    }

    const due = round2(sub(computed.total, paid));

    await tx.purchaseItem.deleteMany({ where: { purchaseId: id } });

    const updated = await tx.purchase.update({
      where: { id },
      data: {
        supplierMemoNo: input.supplierMemoNo?.trim() || null,
        supplierId: input.supplierId,
        accountId: paid.gt(0) ? accountId : null,
        date: purchaseDate,
        subtotal: computed.subtotal.toFixed(2),
        discount: computed.discount.toFixed(2),
        transportCost: computed.transportCost.toFixed(2),
        total: computed.total.toFixed(2),
        paid: paid.toFixed(2),
        due: due.toFixed(2),
        status: input.status,
        note: input.note?.trim() || null,
      },
    });

    await tx.purchaseItem.createMany({
      data: computed.lines.map((l) => ({
        purchaseId: updated.id,
        productId: l.productId,
        unitId: l.unitId,
        qty: l.qty.toFixed(3),
        factor: l.factor.toFixed(6),
        qtyBase: l.qtyBase.toFixed(3),
        unitPrice: l.unitPrice.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
        costPerBase: l.costPerBase.toFixed(2),
      })),
    });

    if (input.status === "POSTED") {
      await applyPostingEffects(tx, {
        purchaseId: updated.id,
        invoiceNo: updated.invoiceNo,
        supplierId: updated.supplierId,
        date: purchaseDate,
        paid,
        due,
        accountId,
        lines: computed.lines,
        salePriceUpdates: input.salePriceUpdates,
        actorId,
      });
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action:
        input.status === "POSTED" ? "PURCHASE_POST" : "PURCHASE_DRAFT_UPDATE",
      entity: "Purchase",
      entityId: updated.id,
      before: {
        status: existing.status,
        total: existing.total.toFixed(2),
      },
      after: {
        status: input.status,
        total: computed.total.toFixed(2),
        paid: paid.toFixed(2),
        due: due.toFixed(2),
      },
    });

    return {
      id: updated.id,
      invoiceNo: updated.invoiceNo,
      status: updated.status,
    };
  });
}

export async function postDraftPurchase(
  id: string,
  accountIdOverride: string | undefined,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: { items: true },
    });
    if (!purchase) {
      throw new Error("ক্রয় পাওয়া যায়নি");
    }
    if (purchase.status !== "DRAFT") {
      throw new Error("শুধুমাত্র খসড়া (DRAFT) ক্রয় পোস্ট করা যাবে");
    }
    if (purchase.items.length === 0) {
      throw new Error("ক্রয়ে কোনো প্রোডাক্ট নেই");
    }

    const paid = round2(purchase.paid);
    const due = round2(purchase.due);
    const accountId = accountIdOverride?.trim() || purchase.accountId || null;

    if (paid.gt(0) && !accountId) {
      throw new Error("পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
    }

    await tx.purchase.update({
      where: { id },
      data: {
        status: "POSTED",
        accountId: paid.gt(0) ? accountId : null,
      },
    });

    await applyPostingEffects(tx, {
      purchaseId: purchase.id,
      invoiceNo: purchase.invoiceNo,
      supplierId: purchase.supplierId,
      date: purchase.date,
      paid,
      due,
      accountId,
      lines: purchase.items.map((item) => ({
        productId: item.productId,
        unitId: item.unitId,
        unitPrice: item.unitPrice,
        qtyBase: item.qtyBase,
        costPerBase: item.costPerBase,
      })),
      actorId,
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PURCHASE_POST",
      entity: "Purchase",
      entityId: purchase.id,
      before: { status: "DRAFT" },
      after: {
        status: "POSTED",
        invoiceNo: purchase.invoiceNo,
        total: purchase.total.toFixed(2),
      },
    });
  });
}

export async function cancelPurchase(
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
    const purchase = await tx.purchase.findUnique({
      where: { id },
      include: {
        returns: { select: { id: true }, take: 1 },
        revisions: { select: { id: true } },
        items: {
          include: {
            product: {
              select: { id: true, name: true, nameBn: true, stockQty: true, avgCost: true },
            },
          },
        },
      },
    });

    if (!purchase) {
      throw new Error("ক্রয় পাওয়া যায়নি");
    }
    if (purchase.status !== "POSTED") {
      throw new Error("শুধুমাত্র পোস্টেড ক্রয় বাতিল করা যাবে");
    }
    if (purchase.returns && purchase.returns.length > 0) {
      throw new Error(
        "এই ক্রয়ের বিপরীতে ফেরত এন্ট্রি থাকায় এটি বাতিল করা যাবে না",
      );
    }

    const runningByProduct = new Map<
      string,
      { stock: Decimal; avgCost: Decimal; label: string }
    >();
    for (const item of purchase.items) {
      if (!runningByProduct.has(item.productId)) {
        runningByProduct.set(item.productId, {
          stock: toDec(item.product.stockQty),
          avgCost: toDec(item.product.avgCost),
          label: item.product.nameBn || item.product.name,
        });
      }
    }

    // Reverse stock movements & recompute avgCost
    for (const item of purchase.items) {
      const cur = runningByProduct.get(item.productId)!;
      const qtyBase = toDec(item.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(item.costPerBase);

      const reversed = computeReversedWeightedAvg(
        cur.stock,
        cur.avgCost,
        qtyBase,
        costPerBase,
      );

      if (!reversed) {
        throw new Error(
          `"${cur.label}" এর স্টক নেগেটিভ হয়ে যাবে, তাই ক্রয়টি বাতিল করা যাবে না`,
        );
      }

      runningByProduct.set(item.productId, {
        ...cur,
        stock: reversed.newStock,
        avgCost: reversed.newAvg,
      });

      await tx.product.update({
        where: { id: item.productId },
        data: {
          stockQty: reversed.newStock.toFixed(3),
          avgCost: reversed.newAvg.toFixed(2),
        },
      });

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          date: new Date(),
          type: "ADJUSTMENT",
          qtyBase: qtyBase.negated().toFixed(3),
          costPerBase: costPerBase.toFixed(2),
          balanceAfter: reversed.newStock.toFixed(3),
          refType: "PURCHASE_CANCEL",
          refId: purchase.id,
          note: `ক্রয় বাতিল (${purchase.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    // Refund active paid transactions (IN) & restore account balance
    const activeRefType = purchaseActivePaymentRefType(
      purchase.revisions?.length ?? 0,
    );
    const paidTxns = await tx.transaction.findMany({
      where: {
        refType: activeRefType,
        refId: purchase.id,
        direction: "OUT",
        status: "POSTED",
      },
    });

    for (const txn of paidTxns) {
      const amount = round2(txn.amount);
      const account = await tx.account.findUnique({
        where: { id: txn.accountId },
        select: { id: true, balance: true },
      });
      if (account) {
        const nextBalance = round2(add(account.balance, amount));
        await tx.account.update({
          where: { id: account.id },
          data: { balance: nextBalance.toFixed(2) },
        });
      }

      await tx.transaction.create({
        data: {
          accountId: txn.accountId,
          date: new Date(),
          direction: "IN",
          amount: amount.toFixed(2),
          category: "REFUND",
          refType: "PURCHASE_CANCEL",
          refId: purchase.id,
          partyType: "SUPPLIER",
          partyId: purchase.supplierId,
          note: `ক্রয় বাতিল রিফান্ড (${purchase.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    // Reverse supplier due balance
    const due = round2(purchase.due);
    if (due.gt(0)) {
      const supplier = await tx.supplier.findUnique({
        where: { id: purchase.supplierId },
        select: { id: true, balance: true },
      });
      if (supplier) {
        const nextSupplierBalance = round2(sub(supplier.balance, due));
        await tx.supplier.update({
          where: { id: supplier.id },
          data: { balance: nextSupplierBalance.toFixed(2) },
        });
      }
    }

    const cancelNote = purchase.note
      ? `${purchase.note}\nবাতিলের কারণ: ${trimmedReason}`
      : `বাতিলের কারণ: ${trimmedReason}`;

    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        status: "CANCELLED",
        note: cancelNote,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PURCHASE_CANCEL",
      entity: "Purchase",
      entityId: purchase.id,
      before: { status: "POSTED", invoiceNo: purchase.invoiceNo },
      after: { status: "CANCELLED", reason: trimmedReason },
    });
  });
}

/**
 * Amends a POSTED purchase inside ONE prisma.$transaction:
 * - Blocks if purchase has returns, if any product stock would become negative,
 *   or if paid + prior supplier payment allocations exceed new total.
 * - Reverses old stock & payment effects (with PURCHASE_AMEND_REVERSAL) and
 *   posts new version (with PURCHASE_AMEND / PURCHASE_AMEND_V{n}).
 * - Recomputes product avgCost going forward (cost of already-made sales is not retroactively changed).
 * - Preserves the same invoiceNo and saves a PurchaseRevision snapshot + AuditLog.
 */
export async function editPostedPurchase(
  input: EditPostedPurchaseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string; invoiceNo: string }> {
  const trimmedReason = input.reason.trim();
  if (trimmedReason.length < 2) {
    throw new Error("সংশোধনের কারণ লিখুন");
  }

  const now = dhakaNow();
  const purchaseDate = parseDhakaPurchaseDate(input.date);

  return prismaClient.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id: input.id },
      include: {
        supplier: { select: { id: true, name: true, balance: true } },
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

    if (!purchase) {
      throw new Error("ক্রয় পাওয়া যায়নি");
    }
    if (purchase.status !== "POSTED") {
      throw new Error("শুধুমাত্র পোস্টেড ক্রয় সংশোধন করা যাবে");
    }
    if (purchase.returns.length > 0) {
      throw new Error(
        "এই ক্রয়ে ফেরত এন্ট্রি আছে — আগে ফেরত বাতিল করুন",
      );
    }

    const allocatedLater = round2(
      purchase.paymentAllocations.reduce(
        (acc, a) => add(acc, a.amount),
        new Decimal(0),
      ),
    );

    if (allocatedLater.gt(0) && input.supplierId !== purchase.supplierId) {
      throw new Error(
        "এই ক্রয়ে ইতিমধ্যে সাপ্লায়ার পরিশোধ হয়েছে — সাপ্লায়ার পরিবর্তন করা যাবে না",
      );
    }

    const newSupplier = await tx.supplier.findUnique({
      where: { id: input.supplierId },
      select: { id: true, name: true, balance: true, isActive: true },
    });
    if (!newSupplier || !newSupplier.isActive) {
      throw new Error("নির্বাচিত সাপ্লায়ার পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const mergedItems = mergeDuplicatePurchaseItems(input.items);

    const allProductIds = Array.from(
      new Set([
        ...purchase.items.map((i) => i.productId),
        ...mergedItems.map((i) => i.productId),
      ]),
    );
    const products = await tx.product.findMany({
      where: { id: { in: allProductIds } },
      include: {
        productUnits: {
          include: {
            unit: { select: { id: true, nameBn: true, allowFraction: true } },
          },
        },
      },
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const rawLines: RawPurchaseLineForCalc[] = mergedItems.map((item) => {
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
      return {
        productId: item.productId,
        unitId: item.unitId,
        qty: item.qty,
        factor: pu.factor,
        unitPrice: item.unitPrice,
        unit: pu.unit,
      };
    });

    const computed = computePurchaseLines({
      items: rawLines,
      discount: input.discount || 0,
      transportCost: input.transportCost || 0,
    });

    const newInitialPaid = round2(input.paid || 0);
    if (newInitialPaid.lt(0)) {
      throw new Error("পরিশোধের পরিমাণ নেগেটিভ হতে পারবে না");
    }
    if (computed.total.lt(allocatedLater)) {
      throw new Error(
        `এই ক্রয়ে ইতিমধ্যে ৳${allocatedLater.toFixed(2)} পরিশোধ করা হয়েছে; নতুন মোট বিল তার চেয়ে কম হতে পারবে না`,
      );
    }

    const newPaidTotal = round2(add(newInitialPaid, allocatedLater));
    if (newPaidTotal.gt(computed.total)) {
      throw new Error(
        "মোট পরিশোধ (আগের পেমেন্টসহ) নতুন বিলের চেয়ে বেশি হতে পারবে না",
      );
    }
    const newDue = round2(sub(computed.total, newPaidTotal));
    const accountId = newInitialPaid.gt(0)
      ? input.accountId?.trim() || null
      : null;

    if (newInitialPaid.gt(0) && !accountId) {
      throw new Error("পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
    }

    let newPayAccount: { id: string; name: string; balance: Prisma.Decimal } | null =
      null;
    if (accountId) {
      newPayAccount = await tx.account.findUnique({
        where: { id: accountId },
        select: { id: true, name: true, balance: true },
      });
      if (!newPayAccount) {
        throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি");
      }
    }

    // Step 1: Verify final stock for every touched product will NOT go negative
    const oldQtyByProd = new Map<string, Decimal>();
    for (const oldItem of purchase.items) {
      oldQtyByProd.set(
        oldItem.productId,
        add(oldQtyByProd.get(oldItem.productId) ?? 0, oldItem.qtyBase),
      );
    }
    const newQtyByProd = new Map<string, Decimal>();
    for (const newLine of computed.lines) {
      newQtyByProd.set(
        newLine.productId,
        add(newQtyByProd.get(newLine.productId) ?? 0, newLine.qtyBase),
      );
    }

    for (const productId of allProductIds) {
      const p = productMap.get(productId)!;
      const curStock = toDec(p.stockQty);
      const removed = oldQtyByProd.get(productId) ?? new Decimal(0);
      const added = newQtyByProd.get(productId) ?? new Decimal(0);
      const finalStock = add(sub(curStock, removed), added).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      if (finalStock.lt(0)) {
        const label = p.nameBn || p.name;
        throw new Error(
          `"${label}" এর স্টক নেগেটিভ হয়ে যাবে, তাই ক্রয়টি সংশোধন করা যাবে না`,
        );
      }
    }

    // Step 2: Determine revision version & active old payment transactions
    const prevRevCount = purchase.revisions.length;
    const nextVersion = prevRevCount + 1;
    const prevActiveRefType = purchaseActivePaymentRefType(prevRevCount);
    const nextActiveRefType = purchaseActivePaymentRefType(nextVersion);

    const oldPaidTxns = await tx.transaction.findMany({
      where: {
        refType: prevActiveRefType,
        refId: purchase.id,
        direction: "OUT",
        status: "POSTED",
      },
      include: { account: { select: { id: true, name: true, balance: true } } },
      orderBy: { createdAt: "asc" },
    });

    // Step 3: Reverse old stock movements & apply new stock movements with avgCost recomputation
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

    for (const oldItem of purchase.items) {
      const cur = runningByProduct.get(oldItem.productId)!;
      const qtyBase = toDec(oldItem.qtyBase).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(oldItem.costPerBase);

      const reversed = computeReversedWeightedAvg(
        cur.stock,
        cur.avgCost,
        qtyBase,
        costPerBase,
      );
      // If some stock from this purchase was already sold, transient stock can dip < 0 before new lines add back;
      // final stock >= 0 was already verified above, and avgCost will be set from the new costPerBase going forward.
      const nextStock = reversed
        ? reversed.newStock
        : sub(cur.stock, qtyBase).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
      const nextAvg = reversed ? reversed.newAvg : cur.avgCost;

      runningByProduct.set(oldItem.productId, {
        stock: nextStock,
        avgCost: nextAvg,
      });

      await tx.stockMovement.create({
        data: {
          productId: oldItem.productId,
          date: now,
          type: "ADJUSTMENT",
          qtyBase: qtyBase.negated().toFixed(3),
          costPerBase: costPerBase.toFixed(2),
          balanceAfter: nextStock.toFixed(3),
          refType: "PURCHASE_AMEND_REVERSAL",
          refId: purchase.id,
          note: `ক্রয় সংশোধন #${nextVersion} রিভার্স (${purchase.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    for (const line of computed.lines) {
      const cur = runningByProduct.get(line.productId)!;
      const { newStock, newAvg } = computeNewWeightedAvg(
        cur.stock,
        cur.avgCost,
        line.qtyBase,
        line.costPerBase,
      );
      runningByProduct.set(line.productId, { stock: newStock, avgCost: newAvg });

      await tx.stockMovement.create({
        data: {
          productId: line.productId,
          date: purchaseDate,
          type: "PURCHASE",
          qtyBase: line.qtyBase.toFixed(3),
          costPerBase: line.costPerBase.toFixed(2),
          balanceAfter: newStock.toFixed(3),
          refType: "PURCHASE_AMEND",
          refId: purchase.id,
          note: `ক্রয় সংশোধন #${nextVersion} (${purchase.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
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

    // Step 4: Reverse old payment transactions & post new payment transaction
    const accountRunningBal = new Map<string, Decimal>();
    for (const oldTxn of oldPaidTxns) {
      if (!accountRunningBal.has(oldTxn.accountId)) {
        accountRunningBal.set(oldTxn.accountId, round2(oldTxn.account.balance));
      }
    }
    if (newPayAccount && !accountRunningBal.has(newPayAccount.id)) {
      accountRunningBal.set(newPayAccount.id, round2(newPayAccount.balance));
    }

    for (const oldTxn of oldPaidTxns) {
      const amt = round2(oldTxn.amount);
      const nextBal = round2(add(accountRunningBal.get(oldTxn.accountId)!, amt));
      accountRunningBal.set(oldTxn.accountId, nextBal);

      await tx.transaction.create({
        data: {
          accountId: oldTxn.accountId,
          date: now,
          direction: "IN",
          amount: amt.toFixed(2),
          category: "REFUND",
          status: "POSTED",
          refType: "PURCHASE_AMEND_REVERSAL",
          refId: purchase.id,
          partyType: "SUPPLIER",
          partyId: purchase.supplierId,
          note: `ক্রয় সংশোধন #${nextVersion} রিভার্স (${purchase.invoiceNo}): ${trimmedReason}`,
          createdById: actorId,
        },
      });
    }

    if (newInitialPaid.gt(0) && newPayAccount) {
      const nextBal = round2(
        sub(accountRunningBal.get(newPayAccount.id)!, newInitialPaid),
      );
      accountRunningBal.set(newPayAccount.id, nextBal);

      await tx.transaction.create({
        data: {
          accountId: newPayAccount.id,
          date: purchaseDate,
          direction: "OUT",
          amount: newInitialPaid.toFixed(2),
          category: "PURCHASE",
          status: "POSTED",
          refType: nextActiveRefType,
          refId: purchase.id,
          partyType: "SUPPLIER",
          partyId: newSupplier.id,
          note: `ক্রয় সংশোধন #${nextVersion} (${purchase.invoiceNo})`,
          createdById: actorId,
        },
      });
    }

    for (const [accId, bal] of accountRunningBal.entries()) {
      await tx.account.update({
        where: { id: accId },
        data: { balance: bal.toFixed(2) },
      });
    }

    // Step 5: Update supplier balance(s)
    const oldDue = round2(purchase.due);
    if (purchase.supplierId === newSupplier.id) {
      const deltaDue = round2(sub(newDue, oldDue));
      if (!deltaDue.isZero()) {
        const nextSupBal = round2(add(purchase.supplier.balance, deltaDue));
        await tx.supplier.update({
          where: { id: purchase.supplierId },
          data: { balance: nextSupBal.toFixed(2) },
        });
      }
    } else {
      if (!oldDue.isZero()) {
        const nextOldBal = round2(sub(purchase.supplier.balance, oldDue));
        await tx.supplier.update({
          where: { id: purchase.supplierId },
          data: { balance: nextOldBal.toFixed(2) },
        });
      }
      if (!newDue.isZero()) {
        const nextNewBal = round2(add(newSupplier.balance, newDue));
        await tx.supplier.update({
          where: { id: newSupplier.id },
          data: { balance: nextNewBal.toFixed(2) },
        });
      }
    }

    // Step 5.5: Apply latest purchasePrice & any changed salePrice updates (never rolled back automatically)
    const priceChanges = await applyPurchasePriceUpdates(tx, {
      purchaseId: purchase.id,
      invoiceNo: purchase.invoiceNo,
      purchasedLines: computed.lines.map((l) => ({
        productId: l.productId,
        unitId: l.unitId,
        unitPrice: l.unitPrice,
      })),
      salePriceUpdates: input.salePriceUpdates,
      actorId,
    });

    // Step 6: Save PurchaseRevision snapshot
    const oldDateYmd = formatInTimeZone(purchase.date, DHAKA_TZ, "yyyy-MM-dd");
    const newDateYmd = input.date;
    const oldLineSnaps: RevisionLineSnapshot[] = purchase.items.map((it) => ({
      productId: it.productId,
      productName: it.product.nameBn || it.product.name,
      unitId: it.unitId,
      unitNameBn: it.unit.nameBn,
      qty: toDec(it.qty).toString(),
      unitPrice: it.unitPrice.toFixed(2),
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
        lineTotal: l.lineTotal.toFixed(2),
      };
    });

    const changes = buildRevisionChanges({
      partyLabel: "সাপ্লায়ার",
      oldPartyName: purchase.supplier.name,
      newPartyName: newSupplier.name,
      oldDateYmd,
      newDateYmd,
      oldTotal: purchase.total.toFixed(2),
      newTotal: computed.total.toFixed(2),
      oldDiscount: purchase.discount.toFixed(2),
      newDiscount: computed.discount.toFixed(2),
      oldTransport: purchase.transportCost.toFixed(2),
      newTransport: computed.transportCost.toFixed(2),
      oldPaid: purchase.paid.toFixed(2),
      newPaid: newPaidTotal.toFixed(2),
      oldLines: oldLineSnaps,
      newLines: newLineSnaps,
    });

    for (const pc of priceChanges) {
      const oldTxt = pc.oldPrice ? formatBDTBn(pc.oldPrice) : "নেই";
      changes.push(
        `বিক্রয় মূল্য: ${pc.productName} (${pc.unitNameBn}) ${oldTxt} → ${formatBDTBn(pc.newPrice)}`,
      );
    }

    const snapshot: RevisionSnapshotData = {
      partyName: purchase.supplier.name,
      dateYmd: oldDateYmd,
      subtotal: purchase.subtotal.toFixed(2),
      discount: purchase.discount.toFixed(2),
      transportCost: purchase.transportCost.toFixed(2),
      total: purchase.total.toFixed(2),
      paid: purchase.paid.toFixed(2),
      due: purchase.due.toFixed(2),
      note: purchase.note,
      payments: oldPaidTxns.map((t) => ({
        accountName: t.account.name,
        amount: t.amount.toFixed(2),
      })),
      priceChanges: priceChanges.length > 0 ? priceChanges : undefined,
      lines: oldLineSnaps,
      changes,
    };

    await tx.purchaseRevision.create({
      data: {
        purchaseId: purchase.id,
        version: nextVersion,
        reason: trimmedReason,
        snapshot: snapshot as unknown as Prisma.InputJsonValue,
        editedById: actorId,
        editedAt: now,
      },
    });

    // Step 7: Replace PurchaseItems & update Purchase header (same invoiceNo!)
    await tx.purchaseItem.deleteMany({ where: { purchaseId: purchase.id } });
    await tx.purchase.update({
      where: { id: purchase.id },
      data: {
        supplierId: newSupplier.id,
        supplierMemoNo: input.supplierMemoNo?.trim() || null,
        date: purchaseDate,
        accountId,
        subtotal: computed.subtotal.toFixed(2),
        discount: computed.discount.toFixed(2),
        transportCost: computed.transportCost.toFixed(2),
        total: computed.total.toFixed(2),
        paid: newPaidTotal.toFixed(2),
        due: newDue.toFixed(2),
        note: input.note?.trim() || null,
        items: {
          create: computed.lines.map((l) => ({
            productId: l.productId,
            unitId: l.unitId,
            qty: l.qty.toFixed(3),
            factor: l.factor.toFixed(6),
            qtyBase: l.qtyBase.toFixed(3),
            unitPrice: l.unitPrice.toFixed(2),
            lineTotal: l.lineTotal.toFixed(2),
            costPerBase: l.costPerBase.toFixed(2),
          })),
        },
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PURCHASE_AMEND",
      entity: "Purchase",
      entityId: purchase.id,
      before: {
        invoiceNo: purchase.invoiceNo,
        supplierId: purchase.supplierId,
        total: purchase.total.toFixed(2),
        paid: purchase.paid.toFixed(2),
        due: purchase.due.toFixed(2),
      },
      after: {
        version: nextVersion,
        reason: trimmedReason,
        supplierId: newSupplier.id,
        total: computed.total.toFixed(2),
        paid: newPaidTotal.toFixed(2),
        due: newDue.toFixed(2),
        changes,
      },
    });

    return { id: purchase.id, invoiceNo: purchase.invoiceNo };
  });
}

// ---------------------------------------------------------------------------
// Queries for list, detail, and form options
// ---------------------------------------------------------------------------

export interface PurchaseListItem {
  id: string;
  invoiceNo: string;
  supplierMemoNo: string | null;
  date: string;
  supplierId: string;
  supplierName: string;
  total: string;
  paid: string;
  due: string;
  status: DocStatus;
  canEditPosted: boolean;
  isRevised: boolean;
}

export interface ListPurchasesResult {
  items: PurchaseListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  sumTotal: string;
  sumPaid: string;
  sumDue: string;
}

export async function listPurchases(params: {
  range: DateRange;
  supplierId?: string;
  status?: "ALL" | DocStatus;
  search?: string;
  page?: number;
  pageSize?: number;
}): Promise<ListPurchasesResult> {
  const pageSize = params.pageSize ?? PURCHASES_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);

  const andConditions: Prisma.PurchaseWhereInput[] = [
    { date: { gte: params.range.start, lte: params.range.end } },
  ];

  if (params.supplierId) {
    andConditions.push({ supplierId: params.supplierId });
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
          { supplierMemoNo: { contains: v, mode: "insensitive" } },
          { supplier: { name: { contains: v, mode: "insensitive" } } },
          { supplier: { phone: { contains: v, mode: "insensitive" } } },
        ]),
      });
    }
  }

  const where: Prisma.PurchaseWhereInput = { AND: andConditions };
  // Exclude CANCELLED from footer sums when viewing "ALL" so cancelled docs don't inflate totals
  const sumWhere: Prisma.PurchaseWhereInput =
    !params.status || params.status === "ALL"
      ? { AND: [...andConditions, { status: { not: "CANCELLED" } }] }
      : where;

  const [totalCount, sumAgg, rows] = await Promise.all([
    db.purchase.count({ where }),
    db.purchase.aggregate({
      where: sumWhere,
      _sum: { total: true, paid: true, due: true },
    }),
    db.purchase.findMany({
      where,
      select: {
        id: true,
        invoiceNo: true,
        supplierMemoNo: true,
        date: true,
        supplierId: true,
        total: true,
        paid: true,
        due: true,
        status: true,
        supplier: { select: { name: true } },
        _count: { select: { returns: true, revisions: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((p) => ({
      id: p.id,
      invoiceNo: p.invoiceNo,
      supplierMemoNo: p.supplierMemoNo,
      date: p.date.toISOString(),
      supplierId: p.supplierId,
      supplierName: p.supplier.name,
      total: p.total.toFixed(2),
      paid: p.paid.toFixed(2),
      due: p.due.toFixed(2),
      status: p.status,
      canEditPosted: p.status === "POSTED" && p._count.returns === 0,
      isRevised: p._count.revisions > 0,
    })),
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    sumTotal: round2(sumAgg._sum.total ?? 0).toFixed(2),
    sumPaid: round2(sumAgg._sum.paid ?? 0).toFixed(2),
    sumDue: round2(sumAgg._sum.due ?? 0).toFixed(2),
  };
}

export interface PurchaseDetailData {
  id: string;
  invoiceNo: string;
  supplierMemoNo: string | null;
  date: string;
  dateYmd: string;
  supplierId: string;
  supplierName: string;
  supplierPhone: string | null;
  supplierAddress: string | null;
  accountId: string | null;
  accountName: string | null;
  subtotal: string;
  discount: string;
  transportCost: string;
  total: string;
  paid: string;
  due: string;
  allocatedLater: string;
  initialPaid: string;
  status: DocStatus;
  hasReturnableItems: boolean;
  canEditPosted: boolean;
  isRevised: boolean;
  note: string | null;
  createdByName: string;
  revisions: RevisionHistoryEntry[];
  returns: Array<{
    id: string;
    date: string;
    total: string;
    note: string | null;
    createdByName: string;
    items: Array<{
      productName: string;
      productNameBn: string | null;
      unitNameBn: string;
      qty: string;
      amount: string;
    }>;
  }>;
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
    factor: string;
    qtyBase: string;
    unitPrice: string;
    lineTotal: string;
    costPerBase: string;
  }>;
}

export async function getPurchaseDetail(
  id: string,
): Promise<PurchaseDetailData | null> {
  const p = await db.purchase.findUnique({
    where: { id },
    include: {
      supplier: true,
      account: { select: { id: true, name: true } },
      createdBy: { select: { name: true } },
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
          unit: { select: { id: true, nameBn: true } },
          returnItems: { select: { qty: true } },
        },
        orderBy: { createdAt: "asc" },
      },
      returns: {
        include: {
          createdBy: { select: { name: true } },
          items: {
            include: {
              purchaseItem: {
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

  if (!p) return null;

  const hasReturnableItems =
    p.status === "POSTED" &&
    p.items.some((item) => {
      const returned = item.returnItems.reduce(
        (acc, r) => add(acc, r.qty),
        new Decimal(0),
      );
      return toDec(item.qty).gt(returned);
    });

  const allocatedLater = round2(
    p.paymentAllocations.reduce((acc, a) => add(acc, a.amount), new Decimal(0)),
  );
  const initialPaid = Decimal.max(0, round2(sub(p.paid, allocatedLater)));
  const revisions: RevisionHistoryEntry[] = p.revisions.map((r) => ({
    id: r.id,
    version: r.version,
    reason: r.reason,
    editedByName: r.editedBy.name,
    editedAt: r.editedAt.toISOString(),
    snapshot: r.snapshot as unknown as RevisionSnapshotData,
  }));

  return {
    id: p.id,
    invoiceNo: p.invoiceNo,
    supplierMemoNo: p.supplierMemoNo,
    date: p.date.toISOString(),
    dateYmd: formatInTimeZone(p.date, DHAKA_TZ, "yyyy-MM-dd"),
    supplierId: p.supplierId,
    supplierName: p.supplier.name,
    supplierPhone: p.supplier.phone,
    supplierAddress: p.supplier.address,
    accountId: p.accountId,
    accountName: p.account?.name ?? null,
    subtotal: p.subtotal.toFixed(2),
    discount: p.discount.toFixed(2),
    transportCost: p.transportCost.toFixed(2),
    total: p.total.toFixed(2),
    paid: p.paid.toFixed(2),
    due: p.due.toFixed(2),
    allocatedLater: allocatedLater.toFixed(2),
    initialPaid: initialPaid.toFixed(2),
    status: p.status,
    hasReturnableItems,
    canEditPosted: p.status === "POSTED" && p.returns.length === 0,
    isRevised: revisions.length > 0,
    note: p.note,
    createdByName: p.createdBy.name,
    revisions,
    returns: p.returns.map((ret) => ({
      id: ret.id,
      date: ret.date.toISOString(),
      total: ret.total.toFixed(2),
      note: ret.note,
      createdByName: ret.createdBy.name,
      items: ret.items.map((ri) => ({
        productName: ri.purchaseItem.product.name,
        productNameBn: ri.purchaseItem.product.nameBn,
        unitNameBn: ri.purchaseItem.unit.nameBn,
        qty: toDec(ri.qty).toString(),
        amount: ri.amount.toFixed(2),
      })),
    })),
    items: p.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.product.name,
      productNameBn: item.product.nameBn,
      productSku: item.product.sku,
      baseUnitNameBn: item.product.baseUnit.nameBn,
      unitId: item.unitId,
      unitNameBn: item.unit.nameBn,
      qty: toDec(item.qty).toString(),
      factor: toDec(item.factor).toString(),
      qtyBase: toDec(item.qtyBase).toString(),
      unitPrice: item.unitPrice.toFixed(2),
      lineTotal: item.lineTotal.toFixed(2),
      costPerBase: item.costPerBase.toFixed(2),
    })),
  };
}

export interface PurchaseFormProductOption {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  brandName: string | null;
  categoryName: string;
  baseUnitId: string;
  baseUnitNameBn: string;
  stockDisplay: string;
  units: Array<{
    unitId: string;
    name: string;
    nameBn: string;
    factor: string;
    allowFraction: boolean;
    salePrice: string | null;
    purchasePrice: string | null;
    isDefaultPurchase: boolean;
  }>;
}

export interface PurchaseFormSupplierOption {
  id: string;
  name: string;
  phone: string | null;
}

export interface PurchaseFormAccountOption {
  id: string;
  name: string;
  type: string;
  balance: string;
}

export async function getPurchaseFormOptions(): Promise<{
  suppliers: PurchaseFormSupplierOption[];
  accounts: PurchaseFormAccountOption[];
  products: PurchaseFormProductOption[];
}> {
  const [suppliers, accounts, products] = await Promise.all([
    db.supplier.findMany({
      where: { isActive: true },
      select: { id: true, name: true, phone: true },
      orderBy: { name: "asc" },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true, type: true, balance: true },
      orderBy: { name: "asc" },
    }),
    db.product.findMany({
      where: { isActive: true },
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        nameBn: true,
        baseUnitId: true,
        stockQty: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          select: {
            unitId: true,
            factor: true,
            salePrice: true,
            purchasePrice: true,
            isDefaultPurchase: true,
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
          orderBy: { factor: "asc" },
        },
      },
      orderBy: { name: "asc" },
    }),
  ]);

  return {
    suppliers,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: a.balance.toFixed(2),
    })),
    products: products.map((p) => ({
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      nameBn: p.nameBn,
      brandName: p.brand?.name ?? null,
      categoryName: p.category.name,
      baseUnitId: p.baseUnitId,
      baseUnitNameBn: p.baseUnit.nameBn,
      stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
      units: p.productUnits.map((pu) => ({
        unitId: pu.unitId,
        name: pu.unit.name,
        nameBn: pu.unit.nameBn,
        factor: toDec(pu.factor).toString(),
        allowFraction: pu.unit.allowFraction,
        salePrice: pu.salePrice ? pu.salePrice.toFixed(2) : null,
        purchasePrice: pu.purchasePrice ? pu.purchasePrice.toFixed(2) : null,
        isDefaultPurchase: pu.isDefaultPurchase,
      })),
    })),
  };
}
