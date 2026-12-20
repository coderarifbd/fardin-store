import Decimal from "decimal.js";
import type { Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayRange, dhakaNow } from "@/lib/dates";
import {
  add,
  div,
  mul,
  round2,
  sub,
  toDec,
  type DecimalInput,
} from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import { computeNewWeightedAvg } from "@/lib/services/purchase";
import { formatStock, toBase, validateQty } from "@/lib/units-core";
import type {
  CreatePurchaseReturnInput,
  CreateSaleReturnInput,
} from "@/lib/validations/returns";

export interface SaleReturnSlipData {
  id: string;
  saleId: string;
  saleInvoiceNo: string;
  date: string;
  customerName: string;
  customerPhone: string | null;
  customerAddress: string | null;
  refundMethod: "CASH_REFUND" | "REDUCE_DUE";
  accountName: string | null;
  total: string;
  costTotal: string | null;
  note: string | null;
  createdByName: string;
  items: Array<{
    productName: string;
    productNameBn: string | null;
    unitNameBn: string;
    qty: string;
    amount: string;
  }>;
}

/**
 * Compute each sale line's net total after proportional invoice-level discount,
 * ensuring the sum across all lines equals `sale.total` (subtotal - invoiceDiscount).
 */
export function computeSaleLineNetTotals(
  items: readonly { id: string; lineTotal: DecimalInput; qty: DecimalInput }[],
  invoiceDiscount: DecimalInput,
): Map<string, { netLineTotal: Decimal; netUnitPrice: Decimal }> {
  const result = new Map<string, { netLineTotal: Decimal; netUnitPrice: Decimal }>();
  const discount = round2(invoiceDiscount || 0);
  const subtotal = round2(
    items.reduce((acc, item) => add(acc, item.lineTotal), new Decimal(0)),
  );

  let allocatedDiscount = new Decimal(0);
  items.forEach((item, idx) => {
    const lineTotal = round2(item.lineTotal);
    const qty = toDec(item.qty);
    const isLast = idx === items.length - 1;

    let discountShare = new Decimal(0);
    if (discount.gt(0) && subtotal.gt(0)) {
      if (isLast) {
        discountShare = sub(discount, allocatedDiscount);
      } else {
        discountShare = round2(mul(discount, div(lineTotal, subtotal)));
        allocatedDiscount = add(allocatedDiscount, discountShare);
      }
    }

    const netLineTotal = Decimal.max(0, round2(sub(lineTotal, discountShare)));
    const netUnitPrice = qty.gt(0) ? div(netLineTotal, qty) : new Decimal(0);

    result.set(item.id, { netLineTotal, netUnitPrice });
  });

  return result;
}

/**
 * Compute auto (maximum allowed) refund amount for a returned quantity of a sale line.
 */
export function computeMaxLineRefundAmount(
  returnQty: DecimalInput,
  soldQty: DecimalInput,
  netLineTotal: DecimalInput,
): Decimal {
  const rQty = toDec(returnQty);
  const sQty = toDec(soldQty);
  const net = round2(netLineTotal);

  if (rQty.lte(0) || sQty.lte(0) || net.lte(0)) {
    return new Decimal(0);
  }
  if (rQty.gte(sQty)) {
    return net;
  }
  return round2(mul(rQty, div(net, sQty)));
}

/**
 * Recompute weighted average cost after a purchase return removes stock at the
 * original purchase line's costPerBase:
 * - if remaining stock < 0 -> returns null (insufficient stock)
 * - if remaining stock > 0 -> (stock * avg - qtyBase * costPerBase) / (stock - qtyBase), clamped >= 0
 * - if remaining stock == 0 -> keep current avgCost
 */
export function computeAvgAfterPurchaseReturn(
  currentStock: DecimalInput,
  currentAvg: DecimalInput,
  removedQtyBase: DecimalInput,
  removedCostPerBase: DecimalInput,
): { newStock: Decimal; newAvg: Decimal } | null {
  const curQty = toDec(currentStock);
  const curAvg = round2(currentAvg);
  const remQty = toDec(removedQtyBase);
  const remCost = round2(removedCostPerBase);

  const newStock = sub(curQty, remQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  if (newStock.lt(0)) {
    return null;
  }
  if (newStock.isZero()) {
    return { newStock: new Decimal(0), newAvg: curAvg };
  }

  const remainingValue = sub(mul(curQty, curAvg), mul(remQty, remCost));
  const newAvg = remainingValue.lte(0)
    ? new Decimal(0)
    : round2(div(remainingValue, newStock));

  return { newStock, newAvg };
}

export function isSaleReturnAllowedForActor(
  sale: { status: string; createdById: string; date: Date },
  actor: { id: string; role: Role },
  now: Date = dhakaNow(),
): { allowed: boolean; reason?: string } {
  if (sale.status !== "POSTED") {
    return {
      allowed: false,
      reason: "শুধুমাত্র সম্পন্ন বিক্রয়ের ফেরত নেওয়া যাবে",
    };
  }

  if (actor.role === "OWNER" || actor.role === "MANAGER") {
    return { allowed: true };
  }

  if (sale.createdById !== actor.id) {
    return {
      allowed: false,
      reason: "ক্যাশিয়ার শুধুমাত্র নিজের বিক্রয়ের ফেরত নিতে পারবেন",
    };
  }

  const today = dayRange(now);
  if (sale.date.getTime() < today.start.getTime() || sale.date.getTime() > today.end.getTime()) {
    return {
      allowed: false,
      reason: "ক্যাশিয়ার শুধুমাত্র আজকের বিক্রয়ের ফেরত নিতে পারবেন",
    };
  }

  return { allowed: true };
}

export async function createSaleReturn(
  input: CreateSaleReturnInput,
  actor: { id: string; name: string; role: Role },
  prismaClient: typeof db = db,
): Promise<SaleReturnSlipData> {
  const returnDate = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    const sale = await tx.sale.findUnique({
      where: { id: input.saleId },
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
            unit: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                allowFraction: true,
              },
            },
            returnItems: {
              select: { qty: true, amount: true },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!sale) {
      throw new Error("বিক্রয় পাওয়া যায়নি");
    }

    const perm = isSaleReturnAllowedForActor(sale, actor, returnDate);
    if (!perm.allowed) {
      throw new Error(perm.reason ?? "এই বিক্রয়ের ফেরত নেওয়ার অনুমতি নেই");
    }

    const lineNetMap = computeSaleLineNetTotals(sale.items, sale.discount);
    const saleItemMap = new Map(sale.items.map((item) => [item.id, item]));

    const seenLineIds = new Set<string>();
    const preparedLines: Array<{
      saleItem: (typeof sale.items)[number];
      qty: Decimal;
      qtyBase: Decimal;
      amount: Decimal;
      costPerBase: Decimal;
      costTotal: Decimal;
    }> = [];

    for (const reqItem of input.items) {
      if (seenLineIds.has(reqItem.saleItemId)) {
        throw new Error("একই আইটেম দুইবার যোগ করা যাবে না");
      }
      seenLineIds.add(reqItem.saleItemId);

      const saleItem = saleItemMap.get(reqItem.saleItemId);
      if (!saleItem) {
        throw new Error("বিক্রয় আইটেম পাওয়া যায়নি");
      }

      const qty = validateQty(reqItem.qty, saleItem.unit);

      const alreadyReturnedQty = saleItem.returnItems.reduce(
        (acc, r) => add(acc, r.qty),
        new Decimal(0),
      );
      const returnableQty = sub(saleItem.qty, alreadyReturnedQty).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );

      if (qty.gt(returnableQty)) {
        throw new Error(
          `"${saleItem.product.nameBn || saleItem.product.name}" এর ফেরত পরিমাণ ফেরতযোগ্য পরিমাণের (${returnableQty.toString()} ${saleItem.unit.nameBn}) চেয়ে বেশি হতে পারবে না`,
        );
      }

      const netInfo = lineNetMap.get(saleItem.id)!;
      const alreadyReturnedAmount = saleItem.returnItems.reduce(
        (acc, r) => add(acc, r.amount),
        new Decimal(0),
      );
      const remainingNetAmount = Decimal.max(
        0,
        round2(sub(netInfo.netLineTotal, alreadyReturnedAmount)),
      );
      const proportionalMax = computeMaxLineRefundAmount(
        qty,
        saleItem.qty,
        netInfo.netLineTotal,
      );
      const maxRefund = Decimal.min(proportionalMax, remainingNetAmount);

      const amount = round2(reqItem.amount);
      if (amount.lt(0)) {
        throw new Error("ফেরতের টাকা নেগেটিভ হতে পারবে না");
      }
      if (amount.gt(maxRefund)) {
        throw new Error(
          `"${saleItem.product.nameBn || saleItem.product.name}" এর ফেরতের টাকা সর্বোচ্চ ৳${maxRefund.toFixed(2)} এর বেশি হতে পারবে না`,
        );
      }

      const qtyBase = toBase(qty, saleItem.factor).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(saleItem.costPerBase);
      const costTotal = round2(mul(qtyBase, costPerBase));

      preparedLines.push({
        saleItem,
        qty,
        qtyBase,
        amount,
        costPerBase,
        costTotal,
      });
    }

    const totalRefund = round2(
      preparedLines.reduce((acc, l) => add(acc, l.amount), new Decimal(0)),
    );
    const totalCost = round2(
      preparedLines.reduce((acc, l) => add(acc, l.costTotal), new Decimal(0)),
    );

    // Validate refund method BEFORE writing
    let refundAccount: { id: string; name: string; balance: Decimal } | null = null;
    if (input.refundMethod === "REDUCE_DUE") {
      if (sale.customer.isWalkIn) {
        throw new Error(
          "সাধারণ ক্রেতার (Walk-in) জন্য 'বাকি থেকে বাদ' করা যাবে না। অনুগ্রহ করে নগদ ফেরত নির্বাচন করুন।",
        );
      }
      const customerBalance = round2(sale.customer.balance);
      if (customerBalance.lte(0) || customerBalance.lt(totalRefund)) {
        throw new Error(
          `কাস্টমারের পর্যাপ্ত বাকি নেই (বর্তমান বাকি: ৳${customerBalance.toFixed(2)})`,
        );
      }
    } else {
      if (!input.accountId) {
        throw new Error("নগদ ফেরতের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
      }
      const account = await tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, name: true, balance: true, isActive: true },
      });
      if (!account || !account.isActive) {
        throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
      }
      refundAccount = {
        id: account.id,
        name: account.name,
        balance: round2(account.balance),
      };
    }

    const methodTag =
      input.refundMethod === "REDUCE_DUE"
        ? "বাকি থেকে বাদ"
        : `নগদ ফেরত (${refundAccount?.name ?? ""})`;
    const combinedNote = input.note?.trim()
      ? `${methodTag} — ${input.note.trim()}`
      : methodTag;

    // 1) Save SaleReturn + SaleReturnItems
    const saleReturn = await tx.saleReturn.create({
      data: {
        saleId: sale.id,
        date: returnDate,
        total: totalRefund.toFixed(2),
        costTotal: totalCost.toFixed(2),
        note: combinedNote,
        createdById: actor.id,
      },
    });

    await tx.saleReturnItem.createMany({
      data: preparedLines.map((l) => ({
        saleReturnId: saleReturn.id,
        saleItemId: l.saleItem.id,
        qty: l.qty.toFixed(3),
        qtyBase: l.qtyBase.toFixed(3),
        amount: l.amount.toFixed(2),
        costTotal: l.costTotal.toFixed(2),
      })),
    });

    // 2) Update product stockQty (+qtyBase at original costPerBase), recompute avgCost, write StockMovement
    const runningByProduct = new Map<
      string,
      { stock: Decimal; avgCost: Decimal }
    >();
    for (const l of preparedLines) {
      if (!runningByProduct.has(l.saleItem.productId)) {
        runningByProduct.set(l.saleItem.productId, {
          stock: toDec(l.saleItem.product.stockQty),
          avgCost: toDec(l.saleItem.product.avgCost),
        });
      }
    }

    for (const l of preparedLines) {
      const cur = runningByProduct.get(l.saleItem.productId)!;
      const { newStock, newAvg } = computeNewWeightedAvg(
        cur.stock,
        cur.avgCost,
        l.qtyBase,
        l.costPerBase,
      );
      runningByProduct.set(l.saleItem.productId, {
        stock: newStock,
        avgCost: newAvg,
      });

      await tx.product.update({
        where: { id: l.saleItem.productId },
        data: {
          stockQty: newStock.toFixed(3),
          avgCost: newAvg.toFixed(2),
        },
      });

      await tx.stockMovement.create({
        data: {
          productId: l.saleItem.productId,
          date: returnDate,
          type: "SALE_RETURN",
          qtyBase: l.qtyBase.toFixed(3),
          costPerBase: l.costPerBase.toFixed(2),
          balanceAfter: newStock.toFixed(3),
          refType: "SALE_RETURN",
          refId: saleReturn.id,
          note: `বিক্রয় ফেরত (${sale.invoiceNo})`,
          createdById: actor.id,
        },
      });
    }

    // 3) Settlement: Cash Refund (Transaction OUT) OR Reduce Customer Due
    if (input.refundMethod === "CASH_REFUND" && refundAccount && totalRefund.gt(0)) {
      const nextAccBalance = round2(sub(refundAccount.balance, totalRefund));
      await tx.account.update({
        where: { id: refundAccount.id },
        data: { balance: nextAccBalance.toFixed(2) },
      });

      await tx.transaction.create({
        data: {
          accountId: refundAccount.id,
          date: returnDate,
          direction: "OUT",
          amount: totalRefund.toFixed(2),
          category: "REFUND",
          refType: "SALE_RETURN",
          refId: saleReturn.id,
          partyType: "CUSTOMER",
          partyId: sale.customerId,
          note: `বিক্রয় ফেরত (${sale.invoiceNo})`,
          createdById: actor.id,
        },
      });
    } else if (input.refundMethod === "REDUCE_DUE" && totalRefund.gt(0)) {
      const nextCustomerBalance = round2(sub(sale.customer.balance, totalRefund));
      await tx.customer.update({
        where: { id: sale.customerId },
        data: { balance: nextCustomerBalance.toFixed(2) },
      });
    }

    // 4) Audit log
    await writeAuditLog(tx, {
      userId: actor.id,
      action: "SALE_RETURN_CREATE",
      entity: "SaleReturn",
      entityId: saleReturn.id,
      after: {
        saleId: sale.id,
        invoiceNo: sale.invoiceNo,
        refundMethod: input.refundMethod,
        accountId: refundAccount?.id ?? null,
        total: totalRefund.toFixed(2),
        costTotal: totalCost.toFixed(2),
        itemCount: preparedLines.length,
      },
    });

    return {
      id: saleReturn.id,
      saleId: sale.id,
      saleInvoiceNo: sale.invoiceNo,
      date: returnDate.toISOString(),
      customerName: sale.customer.name,
      customerPhone: sale.customer.phone,
      customerAddress: sale.customer.address,
      refundMethod: input.refundMethod,
      accountName: refundAccount?.name ?? null,
      total: totalRefund.toFixed(2),
      costTotal: actor.role === "CASHIER" ? null : totalCost.toFixed(2),
      note: input.note?.trim() || null,
      createdByName: actor.name,
      items: preparedLines.map((l) => ({
        productName: l.saleItem.product.name,
        productNameBn: l.saleItem.product.nameBn,
        unitNameBn: l.saleItem.unit.nameBn,
        qty: l.qty.toString(),
        amount: l.amount.toFixed(2),
      })),
    };
  });
}

export async function createPurchaseReturn(
  input: CreatePurchaseReturnInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string; purchaseId: string; total: string }> {
  const returnDate = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    const purchase = await tx.purchase.findUnique({
      where: { id: input.purchaseId },
      include: {
        supplier: {
          select: { id: true, name: true, balance: true },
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
                baseUnit: {
                  select: { id: true, nameBn: true, dimension: true },
                },
                productUnits: {
                  include: {
                    unit: {
                      select: { id: true, nameBn: true, dimension: true },
                    },
                  },
                },
              },
            },
            unit: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                allowFraction: true,
              },
            },
            returnItems: {
              select: { qty: true },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });

    if (!purchase) {
      throw new Error("ক্রয় পাওয়া যায়নি");
    }
    if (purchase.status !== "POSTED") {
      throw new Error("শুধুমাত্র পোস্টেড ক্রয়ের ফেরত করা যাবে");
    }

    const itemMap = new Map(purchase.items.map((item) => [item.id, item]));
    const seenIds = new Set<string>();

    const preparedLines: Array<{
      purchaseItem: (typeof purchase.items)[number];
      qty: Decimal;
      qtyBase: Decimal;
      amount: Decimal;
      costPerBase: Decimal;
    }> = [];

    for (const reqItem of input.items) {
      if (seenIds.has(reqItem.purchaseItemId)) {
        throw new Error("একই আইটেম দুইবার যোগ করা যাবে না");
      }
      seenIds.add(reqItem.purchaseItemId);

      const purchaseItem = itemMap.get(reqItem.purchaseItemId);
      if (!purchaseItem) {
        throw new Error("ক্রয় আইটেম পাওয়া যায়নি");
      }

      const qty = validateQty(reqItem.qty, purchaseItem.unit);
      const alreadyReturnedQty = purchaseItem.returnItems.reduce(
        (acc, r) => add(acc, r.qty),
        new Decimal(0),
      );
      const returnableQty = sub(
        purchaseItem.qty,
        alreadyReturnedQty,
      ).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

      if (qty.gt(returnableQty)) {
        throw new Error(
          `"${purchaseItem.product.nameBn || purchaseItem.product.name}" এর ফেরত পরিমাণ ফেরতযোগ্য পরিমাণের (${returnableQty.toString()} ${purchaseItem.unit.nameBn}) চেয়ে বেশি হতে পারবে না`,
        );
      }

      const amount = round2(reqItem.amount);
      if (amount.lt(0)) {
        throw new Error("ফেরতের টাকা নেগেটিভ হতে পারবে না");
      }

      const qtyBase = toBase(qty, purchaseItem.factor).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      const costPerBase = round2(purchaseItem.costPerBase);

      preparedLines.push({
        purchaseItem,
        qty,
        qtyBase,
        amount,
        costPerBase,
      });
    }

    // Validate stock availability across all lines before writing
    const runningByProduct = new Map<
      string,
      {
        stock: Decimal;
        avgCost: Decimal;
        label: string;
        productUnits: (typeof purchase.items)[number]["product"]["productUnits"];
        baseUnit: (typeof purchase.items)[number]["product"]["baseUnit"];
      }
    >();

    for (const l of preparedLines) {
      if (!runningByProduct.has(l.purchaseItem.productId)) {
        runningByProduct.set(l.purchaseItem.productId, {
          stock: toDec(l.purchaseItem.product.stockQty),
          avgCost: toDec(l.purchaseItem.product.avgCost),
          label: l.purchaseItem.product.nameBn || l.purchaseItem.product.name,
          productUnits: l.purchaseItem.product.productUnits,
          baseUnit: l.purchaseItem.product.baseUnit,
        });
      }
    }

    const stockUpdates: Array<{
      productId: string;
      qtyBase: Decimal;
      costPerBase: Decimal;
      newStock: Decimal;
      newAvg: Decimal;
    }> = [];

    for (const l of preparedLines) {
      const cur = runningByProduct.get(l.purchaseItem.productId)!;
      const computed = computeAvgAfterPurchaseReturn(
        cur.stock,
        cur.avgCost,
        l.qtyBase,
        l.costPerBase,
      );
      if (!computed) {
        const availableDisplay = formatStock(
          cur.stock,
          cur.productUnits,
          cur.baseUnit,
        );
        throw new Error(
          `"${cur.label}" এর পর্যাপ্ত স্টক নেই (বর্তমান স্টক: ${availableDisplay})`,
        );
      }
      runningByProduct.set(l.purchaseItem.productId, {
        ...cur,
        stock: computed.newStock,
        avgCost: computed.newAvg,
      });
      stockUpdates.push({
        productId: l.purchaseItem.productId,
        qtyBase: l.qtyBase,
        costPerBase: l.costPerBase,
        newStock: computed.newStock,
        newAvg: computed.newAvg,
      });
    }

    const totalAmount = round2(
      preparedLines.reduce((acc, l) => add(acc, l.amount), new Decimal(0)),
    );

    let refundAccount: { id: string; name: string; balance: Decimal } | null = null;
    if (input.settlementMethod === "CASH_REFUND") {
      if (!input.accountId) {
        throw new Error("নগদ ফেরত গ্রহণের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
      }
      const account = await tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, name: true, balance: true, isActive: true },
      });
      if (!account || !account.isActive) {
        throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
      }
      refundAccount = {
        id: account.id,
        name: account.name,
        balance: round2(account.balance),
      };
    }

    const methodTag =
      input.settlementMethod === "REDUCE_DUE"
        ? "বাকি থেকে বাদ"
        : `নগদ ফেরত পেয়েছি (${refundAccount?.name ?? ""})`;
    const combinedNote = input.note?.trim()
      ? `${methodTag} — ${input.note.trim()}`
      : methodTag;

    // 1) Save PurchaseReturn + PurchaseReturnItems
    const purchaseReturn = await tx.purchaseReturn.create({
      data: {
        purchaseId: purchase.id,
        date: returnDate,
        total: totalAmount.toFixed(2),
        note: combinedNote,
        createdById: actorId,
      },
    });

    await tx.purchaseReturnItem.createMany({
      data: preparedLines.map((l) => ({
        purchaseReturnId: purchaseReturn.id,
        purchaseItemId: l.purchaseItem.id,
        qty: l.qty.toFixed(3),
        qtyBase: l.qtyBase.toFixed(3),
        amount: l.amount.toFixed(2),
      })),
    });

    // 2) Update Product stockQty & avgCost + write PURCHASE_RETURN StockMovements
    for (const upd of stockUpdates) {
      await tx.product.update({
        where: { id: upd.productId },
        data: {
          stockQty: upd.newStock.toFixed(3),
          avgCost: upd.newAvg.toFixed(2),
        },
      });

      await tx.stockMovement.create({
        data: {
          productId: upd.productId,
          date: returnDate,
          type: "PURCHASE_RETURN",
          qtyBase: upd.qtyBase.negated().toFixed(3),
          costPerBase: upd.costPerBase.toFixed(2),
          balanceAfter: upd.newStock.toFixed(3),
          refType: "PURCHASE_RETURN",
          refId: purchaseReturn.id,
          note: `ক্রয় ফেরত (${purchase.invoiceNo})`,
          createdById: actorId,
        },
      });
    }

    // 3) Settlement: Reduce supplier balance OR Cash refund IN
    if (input.settlementMethod === "REDUCE_DUE" && totalAmount.gt(0)) {
      const nextSupplierBalance = round2(sub(purchase.supplier.balance, totalAmount));
      await tx.supplier.update({
        where: { id: purchase.supplierId },
        data: { balance: nextSupplierBalance.toFixed(2) },
      });
    } else if (
      input.settlementMethod === "CASH_REFUND" &&
      refundAccount &&
      totalAmount.gt(0)
    ) {
      const nextAccBalance = round2(add(refundAccount.balance, totalAmount));
      await tx.account.update({
        where: { id: refundAccount.id },
        data: { balance: nextAccBalance.toFixed(2) },
      });

      await tx.transaction.create({
        data: {
          accountId: refundAccount.id,
          date: returnDate,
          direction: "IN",
          amount: totalAmount.toFixed(2),
          category: "REFUND",
          refType: "PURCHASE_RETURN",
          refId: purchaseReturn.id,
          partyType: "SUPPLIER",
          partyId: purchase.supplierId,
          note: `ক্রয় ফেরত (${purchase.invoiceNo})`,
          createdById: actorId,
        },
      });
    }

    // 4) Audit log
    await writeAuditLog(tx, {
      userId: actorId,
      action: "PURCHASE_RETURN_CREATE",
      entity: "PurchaseReturn",
      entityId: purchaseReturn.id,
      after: {
        purchaseId: purchase.id,
        invoiceNo: purchase.invoiceNo,
        settlementMethod: input.settlementMethod,
        accountId: refundAccount?.id ?? null,
        total: totalAmount.toFixed(2),
        itemCount: preparedLines.length,
      },
    });

    return {
      id: purchaseReturn.id,
      purchaseId: purchase.id,
      total: totalAmount.toFixed(2),
    };
  });
}

// ---------------------------------------------------------------------------
// Queries for Return Forms
// ---------------------------------------------------------------------------

export interface SaleReturnFormLine {
  saleItemId: string;
  productId: string;
  productName: string;
  productNameBn: string | null;
  unitNameBn: string;
  allowFraction: boolean;
  soldQty: string;
  alreadyReturnedQty: string;
  returnableQty: string;
  netLineTotal: string;
  remainingNetAmount: string;
  netUnitPrice: string;
}

export interface SaleReturnFormData {
  saleId: string;
  invoiceNo: string;
  date: string;
  customerId: string;
  customerName: string;
  customerIsWalkIn: boolean;
  customerBalance: string;
  accounts: Array<{ id: string; name: string; type: string; balance: string }>;
  lines: SaleReturnFormLine[];
}

export async function getSaleReturnFormData(
  saleId: string,
  actor: { id: string; role: Role },
): Promise<SaleReturnFormData | "FORBIDDEN" | null> {
  const [sale, accounts] = await Promise.all([
    db.sale.findUnique({
      where: { id: saleId },
      include: {
        customer: {
          select: {
            id: true,
            name: true,
            isWalkIn: true,
            balance: true,
          },
        },
        items: {
          include: {
            product: {
              select: { id: true, name: true, nameBn: true },
            },
            unit: {
              select: { nameBn: true, allowFraction: true },
            },
            returnItems: {
              select: { qty: true, amount: true },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true, type: true, balance: true },
      orderBy: { name: "asc" },
    }),
  ]);

  if (!sale) return null;

  const perm = isSaleReturnAllowedForActor(sale, actor);
  if (!perm.allowed) {
    return "FORBIDDEN";
  }

  const lineNetMap = computeSaleLineNetTotals(sale.items, sale.discount);

  const lines: SaleReturnFormLine[] = sale.items.map((item) => {
    const alreadyReturnedQty = item.returnItems.reduce(
      (acc, r) => add(acc, r.qty),
      new Decimal(0),
    );
    const returnableQty = Decimal.max(
      0,
      sub(item.qty, alreadyReturnedQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    );
    const netInfo = lineNetMap.get(item.id)!;
    const alreadyReturnedAmt = item.returnItems.reduce(
      (acc, r) => add(acc, r.amount),
      new Decimal(0),
    );
    const remainingNetAmount = Decimal.max(
      0,
      round2(sub(netInfo.netLineTotal, alreadyReturnedAmt)),
    );

    return {
      saleItemId: item.id,
      productId: item.productId,
      productName: item.product.name,
      productNameBn: item.product.nameBn,
      unitNameBn: item.unit.nameBn,
      allowFraction: item.unit.allowFraction,
      soldQty: toDec(item.qty).toString(),
      alreadyReturnedQty: alreadyReturnedQty.toString(),
      returnableQty: returnableQty.toString(),
      netLineTotal: netInfo.netLineTotal.toFixed(2),
      remainingNetAmount: remainingNetAmount.toFixed(2),
      netUnitPrice: netInfo.netUnitPrice.toFixed(6),
    };
  });

  return {
    saleId: sale.id,
    invoiceNo: sale.invoiceNo,
    date: sale.date.toISOString(),
    customerId: sale.customerId,
    customerName: sale.customer.name,
    customerIsWalkIn: sale.customer.isWalkIn,
    customerBalance: sale.customer.balance.toFixed(2),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: a.balance.toFixed(2),
    })),
    lines,
  };
}

export interface PurchaseReturnFormLine {
  purchaseItemId: string;
  productId: string;
  productName: string;
  productNameBn: string | null;
  unitNameBn: string;
  baseUnitNameBn: string;
  allowFraction: boolean;
  factor: string;
  costPerBase: string;
  unitCost: string;
  purchasedQty: string;
  alreadyReturnedQty: string;
  returnableQty: string;
  currentStockBase: string;
  currentStockDisplay: string;
  maxReturnableByStock: string;
}

export interface PurchaseReturnFormData {
  purchaseId: string;
  invoiceNo: string;
  date: string;
  supplierId: string;
  supplierName: string;
  supplierBalance: string;
  accounts: Array<{ id: string; name: string; type: string; balance: string }>;
  lines: PurchaseReturnFormLine[];
}

export async function getPurchaseReturnFormData(
  purchaseId: string,
): Promise<PurchaseReturnFormData | null> {
  const [purchase, accounts] = await Promise.all([
    db.purchase.findUnique({
      where: { id: purchaseId },
      include: {
        supplier: {
          select: { id: true, name: true, balance: true },
        },
        items: {
          include: {
            product: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                stockQty: true,
                baseUnit: {
                  select: { id: true, nameBn: true, dimension: true },
                },
                productUnits: {
                  include: {
                    unit: {
                      select: { id: true, nameBn: true, dimension: true },
                    },
                  },
                },
              },
            },
            unit: {
              select: { nameBn: true, allowFraction: true },
            },
            returnItems: {
              select: { qty: true },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true, type: true, balance: true },
      orderBy: { name: "asc" },
    }),
  ]);

  if (!purchase || purchase.status !== "POSTED") return null;

  const lines: PurchaseReturnFormLine[] = purchase.items.map((item) => {
    const alreadyReturnedQty = item.returnItems.reduce(
      (acc, r) => add(acc, r.qty),
      new Decimal(0),
    );
    const returnableQty = Decimal.max(
      0,
      sub(item.qty, alreadyReturnedQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    );
    const factor = toDec(item.factor);
    const stockBase = Decimal.max(0, toDec(item.product.stockQty));
    const stockInUnit = factor.gt(0)
      ? item.unit.allowFraction
        ? div(stockBase, factor).toDecimalPlaces(3, Decimal.ROUND_DOWN)
        : div(stockBase, factor).floor()
      : new Decimal(0);
    const maxByStock = Decimal.min(returnableQty, stockInUnit);
    const unitCost = round2(mul(item.costPerBase, factor));

    return {
      purchaseItemId: item.id,
      productId: item.productId,
      productName: item.product.name,
      productNameBn: item.product.nameBn,
      unitNameBn: item.unit.nameBn,
      baseUnitNameBn: item.product.baseUnit.nameBn,
      allowFraction: item.unit.allowFraction,
      factor: factor.toString(),
      costPerBase: item.costPerBase.toFixed(2),
      unitCost: unitCost.toFixed(2),
      purchasedQty: toDec(item.qty).toString(),
      alreadyReturnedQty: alreadyReturnedQty.toString(),
      returnableQty: returnableQty.toString(),
      currentStockBase: stockBase.toString(),
      currentStockDisplay: formatStock(
        item.product.stockQty,
        item.product.productUnits,
        item.product.baseUnit,
      ),
      maxReturnableByStock: maxByStock.toString(),
    };
  });

  return {
    purchaseId: purchase.id,
    invoiceNo: purchase.invoiceNo,
    date: purchase.date.toISOString(),
    supplierId: purchase.supplierId,
    supplierName: purchase.supplier.name,
    supplierBalance: purchase.supplier.balance.toFixed(2),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: a.balance.toFixed(2),
    })),
    lines,
  };
}
