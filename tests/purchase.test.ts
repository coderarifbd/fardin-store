import { describe, expect, it, vi } from "vitest";
import type { db } from "@/lib/db";
import {
  cancelPurchase,
  computeNewWeightedAvg,
  computePurchaseLines,
  computeReversedWeightedAvg,
  createPurchase,
  mergeDuplicatePurchaseItems,
} from "@/lib/services/purchase";

const coilUnit = {
  id: "u-coil",
  name: "coil",
  nameBn: "কয়েল",
  allowFraction: false,
};

const yardUnit = {
  id: "u-yard",
  name: "yard",
  nameBn: "গজ",
  allowFraction: true,
};

describe("purchase cost, weighted average, posting & cancel reversal", () => {
  it("computes +200 গজ and costPerBase = 19.00 for 2 কয়েল (factor 100) @ 1800 + transport 200", () => {
    const computed = computePurchaseLines({
      items: [
        {
          productId: "p-wire",
          unitId: coilUnit.id,
          qty: "2",
          factor: "100",
          unitPrice: "1800",
          unit: coilUnit,
        },
      ],
      discount: "0",
      transportCost: "200",
    });

    expect(computed.subtotal.toFixed(2)).toBe("3600.00");
    expect(computed.total.toFixed(2)).toBe("3800.00");
    expect(computed.lines[0]!.qtyBase.toString()).toBe("200");
    expect(computed.lines[0]!.costPerBase.toFixed(2)).toBe("19.00");
  });

  it("computes weighted average (300×18 + 200×19)/500 = 18.40 and restores 18.00 on cancel", () => {
    const posted = computeNewWeightedAvg("300", "18", "200", "19");
    expect(posted.newStock.toString()).toBe("500");
    expect(posted.newAvg.toFixed(2)).toBe("18.40");

    const reversed = computeReversedWeightedAvg("500", "18.40", "200", "19");
    expect(reversed).not.toBeNull();
    expect(reversed!.newStock.toString()).toBe("300");
    expect(reversed!.newAvg.toFixed(2)).toBe("18.00");
  });

  it("merges duplicate product+unit lines into one line", () => {
    const merged = mergeDuplicatePurchaseItems([
      { productId: "p-1", unitId: "u-coil", qty: "1", unitPrice: "1800" },
      { productId: "p-1", unitId: "u-coil", qty: "2", unitPrice: "1800" },
      { productId: "p-1", unitId: "u-yard", qty: "10", unitPrice: "18" },
    ]);

    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({
      productId: "p-1",
      unitId: "u-coil",
      qty: "3",
    });
  });

  it("posts purchase & cancels it: updates stock, avgCost, Cash (-2000 -> +2000), and supplier balance (+1800 -> -1800)", async () => {
    // Stateful in-memory mock DB for a single product, Cash account, and supplier
    const state = {
      product: {
        id: "p-wire",
        name: "1.5 RM Wire",
        nameBn: "১.৫ আরএম তার",
        stockQty: "300.000",
        avgCost: "18.00",
        baseUnit: yardUnit,
        productUnits: [
          { unitId: coilUnit.id, factor: "100.000000", unit: coilUnit },
          { unitId: yardUnit.id, factor: "1.000000", unit: yardUnit },
        ],
      },
      account: {
        id: "acc-cash",
        name: "ক্যাশ",
        balance: "5000.00",
        isActive: true,
      },
      supplier: {
        id: "sup-1",
        balance: "0.00",
        isActive: true,
      },
      purchase: null as null | {
        id: string;
        invoiceNo: string;
        supplierId: string;
        status: "DRAFT" | "POSTED" | "CANCELLED";
        due: string;
        note: string | null;
      },
      purchaseItems: [] as Array<{
        productId: string;
        qtyBase: string;
        costPerBase: string;
      }>,
      stockMovements: [] as Array<Record<string, unknown>>,
      transactions: [] as Array<{
        accountId: string;
        direction: "IN" | "OUT";
        amount: string;
        category: string;
        refType: string;
        refId: string;
      }>,
      auditLogs: [] as Array<Record<string, unknown>>,
    };

    const mockTx = {
      setting: {
        findFirst: vi.fn().mockResolvedValue({ purchasePrefix: "PUR" }),
      },
      supplier: {
        findUnique: vi.fn().mockImplementation(async () => state.supplier),
        update: vi.fn().mockImplementation(async ({ data }) => {
          state.supplier.balance = data.balance;
          return state.supplier;
        }),
      },
      account: {
        findUnique: vi.fn().mockImplementation(async () => state.account),
        update: vi.fn().mockImplementation(async ({ data }) => {
          state.account.balance = data.balance;
          return state.account;
        }),
      },
      product: {
        findMany: vi.fn().mockImplementation(async () => [state.product]),
        update: vi.fn().mockImplementation(async ({ data }) => {
          state.product.stockQty = data.stockQty;
          state.product.avgCost = data.avgCost;
          return state.product;
        }),
      },
      purchase: {
        findFirst: vi.fn().mockResolvedValue(null),
        findUnique: vi.fn().mockImplementation(async () =>
          state.purchase
            ? {
                ...state.purchase,
                items: state.purchaseItems.map((i) => ({
                  ...i,
                  product: state.product,
                })),
              }
            : null,
        ),
        create: vi.fn().mockImplementation(async ({ data }) => {
          state.purchase = {
            id: "pur-1",
            invoiceNo: data.invoiceNo,
            supplierId: data.supplierId,
            status: data.status,
            due: data.due,
            note: data.note,
          };
          return state.purchase;
        }),
        update: vi.fn().mockImplementation(async ({ data }) => {
          if (state.purchase) {
            state.purchase.status = data.status;
            state.purchase.note = data.note;
          }
          return state.purchase;
        }),
      },
      purchaseItem: {
        createMany: vi.fn().mockImplementation(async ({ data }) => {
          state.purchaseItems = data.map(
            (row: {
              productId: string;
              qtyBase: string;
              costPerBase: string;
            }) => ({
              productId: row.productId,
              qtyBase: row.qtyBase,
              costPerBase: row.costPerBase,
            }),
          );
          return { count: data.length };
        }),
      },
      stockMovement: {
        create: vi.fn().mockImplementation(async ({ data }) => {
          state.stockMovements.push(data);
          return data;
        }),
      },
      transaction: {
        create: vi.fn().mockImplementation(async ({ data }) => {
          state.transactions.push(data);
          return data;
        }),
        findMany: vi.fn().mockImplementation(async () =>
          state.transactions.filter(
            (t) => t.refType === "PURCHASE" && t.direction === "OUT",
          ),
        ),
      },
      auditLog: {
        create: vi.fn().mockImplementation(async ({ data }) => {
          state.auditLogs.push(data);
          return data;
        }),
      },
    };

    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as typeof db;

    // 1. Create & Post purchase: 2 coils (factor 100) @ 1800, transport 200, paid 2000 from Cash
    const created = await createPurchase(
      {
        supplierId: "sup-1",
        date: "2026-06-15",
        supplierMemoNo: "CH-101",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "2",
            unitPrice: "1800",
          },
        ],
        discount: "0",
        transportCost: "200",
        paid: "2000",
        accountId: "acc-cash",
        note: "",
        status: "POSTED",
      },
      "owner-1",
      mockPrisma,
    );

    expect(created.invoiceNo).toBe("PUR-202606-0001");
    expect(state.product.stockQty).toBe("500.000");
    expect(state.product.avgCost).toBe("18.40");
    expect(state.account.balance).toBe("3000.00"); // 5000 - 2000
    expect(state.supplier.balance).toBe("1800.00"); // 0 + (3800 - 2000)
    expect(state.stockMovements).toHaveLength(1);
    expect(state.stockMovements[0]).toMatchObject({
      type: "PURCHASE",
      qtyBase: "200.000",
      costPerBase: "19.00",
      balanceAfter: "500.000",
    });

    // 2. Cancel purchase -> restores 300 গজ, avgCost 18.00, Cash 5000.00, supplier balance 0.00
    await cancelPurchase("pur-1", "ভুল এন্ট্রি", "owner-1", mockPrisma);

    expect(state.purchase?.status).toBe("CANCELLED");
    expect(state.product.stockQty).toBe("300.000");
    expect(state.product.avgCost).toBe("18.00");
    expect(state.account.balance).toBe("5000.00"); // 3000 + 2000 refund
    expect(state.supplier.balance).toBe("0.00"); // 1800 - 1800
    expect(state.stockMovements).toHaveLength(2);
    expect(state.stockMovements[1]).toMatchObject({
      qtyBase: "-200.000",
      costPerBase: "19.00",
      balanceAfter: "300.000",
    });
    expect(state.transactions).toHaveLength(2);
    expect(state.transactions[1]).toMatchObject({
      direction: "IN",
      category: "REFUND",
      amount: "2000.00",
    });
  });

  it("blocks cancel if reversing stock would make product stock negative", async () => {
    const mockTx = {
      purchase: {
        findUnique: vi.fn().mockResolvedValue({
          id: "pur-2",
          invoiceNo: "PUR-202606-0002",
          supplierId: "sup-1",
          status: "POSTED",
          due: "0.00",
          note: null,
          items: [
            {
              productId: "p-wire",
              qtyBase: "200.000",
              costPerBase: "19.00",
              product: {
                id: "p-wire",
                name: "1.5 RM Wire",
                nameBn: "১.৫ আরএম তার",
                stockQty: "150.000", // less than 200!
                avgCost: "18.40",
              },
            },
          ],
        }),
      },
    };

    const mockPrisma = {
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as typeof db;

    await expect(
      cancelPurchase("pur-2", "বাতিল", "owner-1", mockPrisma),
    ).rejects.toThrow("১.৫ আরএম তার");
  });
});
