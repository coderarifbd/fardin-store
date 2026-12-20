import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import { dhakaNow } from "@/lib/dates";
import {
  computeAvgAfterPurchaseReturn,
  computeMaxLineRefundAmount,
  computeSaleLineNetTotals,
  createPurchaseReturn,
  createSaleReturn,
  isSaleReturnAllowedForActor,
} from "@/lib/services/returns";
import { createStockAdjustment, reconcileStock } from "@/lib/services/stock";

const yardUnit = {
  id: "u-yard",
  name: "yard",
  nameBn: "গজ",
  dimension: "LENGTH" as const,
  allowFraction: true,
};

const coilUnit = {
  id: "u-coil",
  name: "coil",
  nameBn: "কয়েল",
  dimension: "PACK" as const,
  allowFraction: false,
};

function createIntegratedMockDb(options?: {
  initialStock?: string;
  initialAvg?: string;
  isWalkIn?: boolean;
  customerBalance?: string;
  supplierBalance?: string;
  cashBalance?: string;
  saleDate?: Date;
  saleCreatedById?: string;
}) {
  const initialStock = options?.initialStock ?? "485.000";
  const initialAvg = options?.initialAvg ?? "18.40";

  const state = {
    product: {
      id: "p-wire",
      sku: "P-0001",
      name: "1.5 RM Wire",
      nameBn: "১.৫ আরএম তার",
      baseUnitId: yardUnit.id,
      stockQty: initialStock,
      avgCost: initialAvg,
      isActive: true,
      baseUnit: yardUnit,
      productUnits: [
        {
          unitId: yardUnit.id,
          factor: "1.000000",
          unit: yardUnit,
        },
        {
          unitId: coilUnit.id,
          factor: "100.000000",
          unit: coilUnit,
        },
      ],
    },
    customer: {
      id: "cust-1",
      name: options?.isWalkIn ? "সাধারণ ক্রেতা" : "করিম ইলেকট্রিশিয়ান",
      phone: options?.isWalkIn ? null : "01712345678",
      address: "মিরপুর-১০",
      balance: options?.customerBalance ?? "0.00",
      isWalkIn: options?.isWalkIn ?? false,
    },
    supplier: {
      id: "sup-1",
      name: "বিআরবি ডিলার",
      balance: options?.supplierBalance ?? "3800.00",
    },
    accounts: new Map([
      [
        "acc-cash",
        {
          id: "acc-cash",
          name: "ক্যাশ",
          type: "CASH" as const,
          balance: options?.cashBalance ?? "5000.00",
          isActive: true,
        },
      ],
    ]),
    sale: {
      id: "sale-1",
      invoiceNo: "INV-20261220-0001",
      customerId: "cust-1",
      date: options?.saleDate ?? dhakaNow(),
      subtotal: "330.00",
      discount: "0.00",
      total: "330.00",
      status: "POSTED",
      createdById: options?.saleCreatedById ?? "user-owner",
      items: [
        {
          id: "sitem-1",
          productId: "p-wire",
          unitId: yardUnit.id,
          qty: "15.000",
          factor: "1.000000",
          qtyBase: "15.000",
          unitPrice: "22.00",
          discount: "0.00",
          lineTotal: "330.00",
          costPerBase: "18.40",
          costTotal: "276.00",
        },
      ],
    },
    purchase: {
      id: "pur-1",
      invoiceNo: "PUR-202612-0001",
      supplierId: "sup-1",
      date: dhakaNow(),
      status: "POSTED",
      items: [
        {
          id: "pitem-1",
          productId: "p-wire",
          unitId: coilUnit.id,
          qty: "2.000",
          factor: "100.000000",
          qtyBase: "200.000",
          unitPrice: "1800.00",
          lineTotal: "3600.00",
          costPerBase: "19.00",
        },
      ],
    },
    saleReturns: [] as Array<Record<string, unknown>>,
    saleReturnItems: [] as Array<{
      saleReturnId: string;
      saleItemId: string;
      qty: string;
      qtyBase: string;
      amount: string;
      costTotal: string;
    }>,
    purchaseReturns: [] as Array<Record<string, unknown>>,
    purchaseReturnItems: [] as Array<{
      purchaseReturnId: string;
      purchaseItemId: string;
      qty: string;
      qtyBase: string;
      amount: string;
    }>,
    // Seed initial movement matching initialStock so reconciliation starts balanced
    stockMovements: [
      {
        id: "mov-init",
        productId: "p-wire",
        type: "OPENING",
        qtyBase: initialStock,
        costPerBase: initialAvg,
        lossValue: null as string | null,
        balanceAfter: initialStock,
        refType: "OPENING",
        refId: null as string | null,
      },
    ] as Array<{
      id: string;
      productId: string;
      type: string;
      qtyBase: string;
      costPerBase: string;
      lossValue: string | null;
      balanceAfter: string;
      refType: string | null;
      refId: string | null;
      note?: string | null;
    }>,
    transactions: [] as Array<{
      accountId: string;
      direction: "IN" | "OUT";
      amount: string;
      category: string;
      refType: string | null;
      refId: string | null;
      partyType: string | null;
      partyId: string | null;
    }>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  let idSeq = 1;

  const mockTx = {
    sale: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        if (where.id !== state.sale.id) return null;
        return {
          ...state.sale,
          customer: state.customer,
          items: state.sale.items.map((it) => ({
            ...it,
            product: state.product,
            unit: yardUnit,
            returnItems: state.saleReturnItems.filter(
              (r) => r.saleItemId === it.id,
            ),
          })),
        };
      }),
    },
    purchase: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        if (where.id !== state.purchase.id) return null;
        return {
          ...state.purchase,
          supplier: state.supplier,
          items: state.purchase.items.map((it) => ({
            ...it,
            product: state.product,
            unit: coilUnit,
            returnItems: state.purchaseReturnItems.filter(
              (r) => r.purchaseItemId === it.id,
            ),
          })),
        };
      }),
    },
    product: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        if (where.id !== state.product.id) return null;
        return state.product;
      }),
      findMany: vi.fn().mockImplementation(async () => [state.product]),
      update: vi.fn().mockImplementation(async ({ data }) => {
        if (data.stockQty !== undefined) state.product.stockQty = data.stockQty;
        if (data.avgCost !== undefined) state.product.avgCost = data.avgCost;
        return state.product;
      }),
    },
    customer: {
      update: vi.fn().mockImplementation(async ({ data }) => {
        state.customer.balance = data.balance;
        return state.customer;
      }),
    },
    supplier: {
      update: vi.fn().mockImplementation(async ({ data }) => {
        state.supplier.balance = data.balance;
        return state.supplier;
      }),
    },
    account: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.accounts.get(where.id) ?? null;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const acc = state.accounts.get(where.id);
        if (acc) acc.balance = data.balance;
        return acc;
      }),
    },
    saleReturn: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `sret-${idSeq++}`, ...data };
        state.saleReturns.push(row);
        return row;
      }),
    },
    saleReturnItem: {
      createMany: vi.fn().mockImplementation(async ({ data }) => {
        for (const item of data) {
          state.saleReturnItems.push(item);
        }
        return { count: data.length };
      }),
    },
    purchaseReturn: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `pret-${idSeq++}`, ...data };
        state.purchaseReturns.push(row);
        return row;
      }),
    },
    purchaseReturnItem: {
      createMany: vi.fn().mockImplementation(async ({ data }) => {
        for (const item of data) {
          state.purchaseReturnItems.push(item);
        }
        return { count: data.length };
      }),
    },
    stockMovement: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = {
          id: `mov-${idSeq++}`,
          lossValue: null,
          ...data,
        };
        state.stockMovements.push(row);
        return row;
      }),
      groupBy: vi.fn().mockImplementation(async () => {
        const sums = new Map<string, Decimal>();
        for (const m of state.stockMovements) {
          const prev = sums.get(m.productId) ?? new Decimal(0);
          sums.set(m.productId, prev.plus(m.qtyBase));
        }
        return Array.from(sums.entries()).map(([productId, sum]) => ({
          productId,
          _sum: { qtyBase: sum.toFixed(3) },
        }));
      }),
    },
    transaction: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        state.transactions.push(data);
        return { id: `txn-${idSeq++}`, ...data };
      }),
    },
    auditLog: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        state.auditLogs.push(data);
        return { id: `audit-${idSeq++}`, ...data };
      }),
    },
  };

  const mockPrisma = {
    ...mockTx,
    $transaction: vi.fn().mockImplementation(async (fn) => fn(mockTx)),
  } as unknown as typeof db;

  return { state, mockPrisma };
}

describe("phase 8: returns and stock adjustment", () => {
  it("computes proportional invoice discount and max refund amount accurately", () => {
    const netMap = computeSaleLineNetTotals(
      [
        { id: "l1", lineTotal: "300.00", qty: "10" },
        { id: "l2", lineTotal: "200.00", qty: "4" },
      ],
      "50.00",
    );
    expect(netMap.get("l1")?.netLineTotal.toFixed(2)).toBe("270.00");
    expect(netMap.get("l2")?.netLineTotal.toFixed(2)).toBe("180.00");
    expect(
      computeMaxLineRefundAmount("5", "10", netMap.get("l1")!.netLineTotal).toFixed(2),
    ).toBe("135.00");
  });

  it("sale 15 গজ at 22 (cost 18.40) -> return 5 গজ cash: stock +5, refund 110, return cost 92, avg unchanged at 18.40", async () => {
    const { state, mockPrisma } = createIntegratedMockDb({
      initialStock: "485.000",
      initialAvg: "18.40",
      cashBalance: "5000.00",
    });

    const slip = await createSaleReturn(
      {
        saleId: "sale-1",
        refundMethod: "CASH_REFUND",
        accountId: "acc-cash",
        note: "ক্রেতা ৫ গজ ফেরত দিয়েছেন",
        items: [{ saleItemId: "sitem-1", qty: "5", amount: "110.00" }],
      },
      { id: "user-owner", name: "মালিক", role: "OWNER" },
      mockPrisma,
    );

    expect(state.product.stockQty).toBe("490.000");
    expect(state.product.avgCost).toBe("18.40");
    expect(slip.total).toBe("110.00");
    expect(slip.costTotal).toBe("92.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("4890.00");

    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      direction: "OUT",
      category: "REFUND",
      amount: "110.00",
      partyType: "CUSTOMER",
      partyId: "cust-1",
      refType: "SALE_RETURN",
    });

    const retMov = state.stockMovements.find((m) => m.type === "SALE_RETURN");
    expect(retMov).toMatchObject({
      qtyBase: "5.000",
      costPerBase: "18.40",
      balanceAfter: "490.000",
    });
    expect(state.auditLogs).toHaveLength(1);
  });

  it("rejects returning more than returnable qty and rejects walk-in 'বাকি থেকে বাদ'", async () => {
    const { mockPrisma } = createIntegratedMockDb({
      initialStock: "485.000",
      initialAvg: "18.40",
      isWalkIn: true,
      customerBalance: "500.00",
    });

    // Return more than sold (16 > 15)
    await expect(
      createSaleReturn(
        {
          saleId: "sale-1",
          refundMethod: "CASH_REFUND",
          accountId: "acc-cash",
          items: [{ saleItemId: "sitem-1", qty: "16", amount: "330.00" }],
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        mockPrisma,
      ),
    ).rejects.toThrow("ফেরতযোগ্য পরিমাণের");

    // Walk-in customer with REDUCE_DUE
    await expect(
      createSaleReturn(
        {
          saleId: "sale-1",
          refundMethod: "REDUCE_DUE",
          items: [{ saleItemId: "sitem-1", qty: "5", amount: "110.00" }],
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        mockPrisma,
      ),
    ).rejects.toThrow("Walk-in");

    // Refund amount higher than auto/max (120 > 110)
    await expect(
      createSaleReturn(
        {
          saleId: "sale-1",
          refundMethod: "CASH_REFUND",
          accountId: "acc-cash",
          items: [{ saleItemId: "sitem-1", qty: "5", amount: "120.00" }],
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        mockPrisma,
      ),
    ).rejects.toThrow("সর্বোচ্চ");
  });

  it("enforces CASHIER sale return restriction (own sale from today only)", () => {
    const now = dhakaNow();
    const yesterday = new Date(now.getTime() - 26 * 60 * 60 * 1000);

    expect(
      isSaleReturnAllowedForActor(
        { status: "POSTED", createdById: "c1", date: now },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(true);

    expect(
      isSaleReturnAllowedForActor(
        { status: "POSTED", createdById: "c2", date: now },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(false);

    expect(
      isSaleReturnAllowedForActor(
        { status: "POSTED", createdById: "c1", date: yesterday },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(false);

    expect(
      isSaleReturnAllowedForActor(
        { status: "POSTED", createdById: "c2", date: yesterday },
        { id: "m1", role: "MANAGER" },
        now,
      ).allowed,
    ).toBe(true);
  });

  it("purchase return 1 কয়েল (costPerBase 19): stock -100, supplier balance -1900, avg recomputed accurately", async () => {
    const { state, mockPrisma } = createIntegratedMockDb({
      initialStock: "500.000",
      initialAvg: "18.40",
      supplierBalance: "3800.00",
    });

    const res = await createPurchaseReturn(
      {
        purchaseId: "pur-1",
        settlementMethod: "REDUCE_DUE",
        note: "১ কয়েল তারে ত্রুটি ছিল",
        items: [{ purchaseItemId: "pitem-1", qty: "1", amount: "1900.00" }],
      },
      "user-owner",
      mockPrisma,
    );

    expect(res.total).toBe("1900.00");
    expect(state.product.stockQty).toBe("400.000");
    // (500 * 18.40 - 100 * 19.00) / 400 = (9200 - 1900) / 400 = 18.25
    expect(state.product.avgCost).toBe("18.25");
    expect(state.supplier.balance).toBe("1900.00");

    const prMov = state.stockMovements.find((m) => m.type === "PURCHASE_RETURN");
    expect(prMov).toMatchObject({
      qtyBase: "-100.000",
      costPerBase: "19.00",
      balanceAfter: "400.000",
    });

    // Edge case: remaining stock == 0 keeps previous avg
    const zeroCase = computeAvgAfterPurchaseReturn("100", "18.25", "100", "19.00");
    expect(zeroCase?.newStock.toFixed(3)).toBe("0.000");
    expect(zeroCase?.newAvg.toFixed(2)).toBe("18.25");
  });

  it("damage 10 গজ -> stock -10, loss value = 10 × avg saved on movement", async () => {
    const { state, mockPrisma } = createIntegratedMockDb({
      initialStock: "400.000",
      initialAvg: "18.25",
    });

    const res = await createStockAdjustment(
      {
        productId: "p-wire",
        unitId: yardUnit.id,
        direction: "OUT",
        qty: "10",
        reason: "DAMAGE",
        note: "পানিতে ভিজে নষ্ট হয়েছে",
      },
      "user-owner",
      mockPrisma,
    );

    expect(state.product.stockQty).toBe("390.000");
    expect(res.signedQtyBase).toBe("-10.000");
    expect(res.lossValue).toBe("182.50");

    const dmgMov = state.stockMovements.find((m) => m.type === "DAMAGE");
    expect(dmgMov).toMatchObject({
      qtyBase: "-10.000",
      costPerBase: "18.25",
      lossValue: "182.50",
      balanceAfter: "390.000",
    });
  });

  it("full flow (sale return + purchase return + damage) leaves zero mismatch on stock reconciliation, and detects tampered cache", async () => {
    const { state, mockPrisma } = createIntegratedMockDb({
      initialStock: "485.000",
      initialAvg: "18.40",
      supplierBalance: "3800.00",
      cashBalance: "5000.00",
    });

    // 1. Sale return 5 গজ (485 -> 490, avg stays 18.40)
    await createSaleReturn(
      {
        saleId: "sale-1",
        refundMethod: "CASH_REFUND",
        accountId: "acc-cash",
        items: [{ saleItemId: "sitem-1", qty: "5", amount: "110.00" }],
      },
      { id: "user-owner", name: "মালিক", role: "OWNER" },
      mockPrisma,
    );

    // 2. Purchase return 1 কয়েল (490 -> 390, avg = (490*18.40 - 100*19)/390 = 18.25)
    await createPurchaseReturn(
      {
        purchaseId: "pur-1",
        settlementMethod: "REDUCE_DUE",
        items: [{ purchaseItemId: "pitem-1", qty: "1", amount: "1900.00" }],
      },
      "user-owner",
      mockPrisma,
    );

    // 3. Damage 10 গজ (390 -> 380, loss = 10 * 18.25 = 182.50)
    const dmg = await createStockAdjustment(
      {
        productId: "p-wire",
        unitId: yardUnit.id,
        direction: "OUT",
        qty: "10",
        reason: "DAMAGE",
        note: "গোডাউনে নষ্ট হয়েছে",
      },
      "user-owner",
      mockPrisma,
    );

    expect(state.product.stockQty).toBe("380.000");
    expect(dmg.lossValue).toBe("182.50");

    // 4. Stock reconciliation -> 0 mismatches
    const reconOk = await reconcileStock(mockPrisma);
    expect(reconOk.totalChecked).toBe(1);
    expect(reconOk.mismatchCount).toBe(0);
    expect(reconOk.mismatches).toHaveLength(0);

    // 5. Simulate cache drift -> reconciliation catches it
    state.product.stockQty = "375.000";
    const reconMismatch = await reconcileStock(mockPrisma);
    expect(reconMismatch.mismatchCount).toBe(1);
    expect(reconMismatch.mismatches[0]).toMatchObject({
      productId: "p-wire",
      cachedQty: "375.000",
      movementsSum: "380.000",
      diff: "-5.000",
    });
  });
});
