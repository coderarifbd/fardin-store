import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import {
  allocatePaymentTransactions,
  cancelSale,
  computeSaleLines,
  createSale,
} from "@/lib/services/sale";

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

function createStatefulMockDb(overrides?: {
  stockQty?: string;
  avgCost?: string;
  isWalkIn?: boolean;
  allowNegativeStock?: boolean;
}) {
  const state = {
    setting: {
      invoicePrefix: "INV",
      allowNegativeStock: overrides?.allowNegativeStock ?? false,
    },
    product: {
      id: "p-wire",
      name: "1.5 RM Wire",
      nameBn: "১.৫ আরএম তার",
      baseUnitId: yardUnit.id,
      stockQty: overrides?.stockQty ?? "500.000",
      avgCost: overrides?.avgCost ?? "18.40",
      isActive: true,
      baseUnit: yardUnit,
      productUnits: [
        {
          unitId: yardUnit.id,
          factor: "1.000000",
          salePrice: "22.00",
          unit: yardUnit,
        },
        {
          unitId: coilUnit.id,
          factor: "100.000000",
          salePrice: "2050.00",
          unit: coilUnit,
        },
      ],
    },
    customer: {
      id: "cust-1",
      name: overrides?.isWalkIn ? "সাধারণ ক্রেতা" : "করিম ইলেকট্রিশিয়ান",
      phone: overrides?.isWalkIn ? null : "01712345678",
      address: "মিরপুর-১০",
      balance: "0.00",
      isWalkIn: overrides?.isWalkIn ?? false,
      isActive: true,
    },
    accounts: new Map([
      [
        "acc-cash",
        {
          id: "acc-cash",
          name: "ক্যাশ",
          type: "CASH" as const,
          balance: "0.00",
          isActive: true,
        },
      ],
      [
        "acc-bkash",
        {
          id: "acc-bkash",
          name: "বিকাশ",
          type: "MOBILE_BANKING" as const,
          balance: "0.00",
          isActive: true,
        },
      ],
    ]),
    sales: [] as Array<Record<string, unknown>>,
    saleItems: [] as Array<{
      saleId: string;
      productId: string;
      qtyBase: string;
      costPerBase: string;
      costTotal: string;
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

  let saleCounter = 0;

  const mockTx = {
    setting: {
      findFirst: vi.fn().mockImplementation(async () => state.setting),
    },
    customer: {
      findUnique: vi.fn().mockImplementation(async () => state.customer),
      update: vi.fn().mockImplementation(async ({ data }) => {
        state.customer.balance = data.balance;
        return state.customer;
      }),
    },
    product: {
      findMany: vi.fn().mockImplementation(async () => [state.product]),
      update: vi.fn().mockImplementation(async ({ data }) => {
        if (data.stockQty !== undefined) state.product.stockQty = data.stockQty;
        if (data.avgCost !== undefined) state.product.avgCost = data.avgCost;
        return state.product;
      }),
    },
    account: {
      findMany: vi.fn().mockImplementation(async ({ where }) => {
        const ids: string[] = where.id.in;
        return ids
          .map((id) => state.accounts.get(id))
          .filter(Boolean)
          .map((a) => ({ ...a! }));
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        const acc = state.accounts.get(where.id);
        return acc ? { ...acc } : null;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const acc = state.accounts.get(where.id);
        if (acc) acc.balance = data.balance;
        return acc;
      }),
    },
    sale: {
      findFirst: vi.fn().mockImplementation(async () => {
        const last = state.sales[state.sales.length - 1];
        return last ? { invoiceNo: last.invoiceNo } : null;
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        const found = state.sales.find((s) => s.id === where.id);
        if (!found) return null;
        return {
          ...found,
          items: state.saleItems
            .filter((i) => i.saleId === found.id)
            .map((i) => ({ ...i, product: state.product })),
        };
      }),
      create: vi.fn().mockImplementation(async ({ data }) => {
        saleCounter++;
        const row = { id: `sale-${saleCounter}`, ...data };
        state.sales.push(row);
        return row;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const found = state.sales.find((s) => s.id === where.id);
        if (found) Object.assign(found, data);
        return found;
      }),
    },
    saleItem: {
      createMany: vi.fn().mockImplementation(async ({ data }) => {
        for (const row of data) {
          state.saleItems.push(row);
        }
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
      findMany: vi.fn().mockImplementation(async ({ where }) =>
        state.transactions.filter(
          (t) =>
            t.refType === where.refType &&
            t.refId === where.refId &&
            t.direction === where.direction,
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

  return { state, mockPrisma };
}

describe("POS sale posting, COGS/profit, split payments & cancel reversal", () => {
  it("sells 15 গজ @ 22 (avg 18.40): stock 485 গজ, costTotal 276.00, grossProfit 54.00", async () => {
    const { state, mockPrisma } = createStatefulMockDb({
      stockQty: "500.000",
      avgCost: "18.40",
    });

    const result = await createSale(
      {
        customerId: "cust-1",
        items: [
          {
            productId: "p-wire",
            unitId: yardUnit.id,
            qty: "15",
            unitPrice: "22",
            discount: "0",
          },
        ],
        discount: "0",
        payments: [{ accountId: "acc-cash", amount: "330" }],
      },
      { id: "u-1", name: "ক্যাশিয়ার", role: "CASHIER" },
      mockPrisma,
    );

    expect(result.total).toBe("330.00");
    expect(state.product.stockQty).toBe("485.000");
    expect(state.product.avgCost).toBe("18.40");
    expect(state.sales[0]).toMatchObject({
      total: "330.00",
      costTotal: "276.00",
      grossProfit: "54.00",
      paid: "330.00",
      due: "0.00",
    });
  });

  it("sells 1 কয়েল (factor 100) @ 2050 (avg 18.40): stock -100 গজ, costTotal 1840.00, grossProfit 210.00", async () => {
    const { state, mockPrisma } = createStatefulMockDb({
      stockQty: "485.000",
      avgCost: "18.40",
    });

    await createSale(
      {
        customerId: "cust-1",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "1",
            unitPrice: "2050",
            discount: "0",
          },
        ],
        discount: "0",
        payments: [{ accountId: "acc-cash", amount: "2050" }],
      },
      { id: "u-1", name: "মালিক", role: "OWNER" },
      mockPrisma,
    );

    expect(state.product.stockQty).toBe("385.000");
    expect(state.sales[0]).toMatchObject({
      total: "2050.00",
      costTotal: "1840.00",
      grossProfit: "210.00",
    });
    expect(state.stockMovements[0]).toMatchObject({
      type: "SALE",
      qtyBase: "-100.000",
      balanceAfter: "385.000",
    });
  });

  it("rejects due sale to walk-in customer", async () => {
    const { mockPrisma } = createStatefulMockDb({
      stockQty: "500.000",
      avgCost: "18.40",
      isWalkIn: true,
    });

    await expect(
      createSale(
        {
          customerId: "cust-1",
          items: [
            {
              productId: "p-wire",
              unitId: yardUnit.id,
              qty: "10",
              unitPrice: "22",
              discount: "0",
            },
          ],
          discount: "0",
          payments: [{ accountId: "acc-cash", amount: "100" }], // due = 120
        },
        { id: "u-1", name: "ক্যাশিয়ার", role: "CASHIER" },
        mockPrisma,
      ),
    ).rejects.toThrow("সাধারণ ক্রেতা");
  });

  it("rejects overselling when allowNegativeStock is false", async () => {
    const { mockPrisma } = createStatefulMockDb({
      stockQty: "50.000",
      avgCost: "18.40",
      allowNegativeStock: false,
    });

    await expect(
      createSale(
        {
          customerId: "cust-1",
          items: [
            {
              productId: "p-wire",
              unitId: coilUnit.id, // 100 গজ > 50 গজ
              qty: "1",
              unitPrice: "2050",
              discount: "0",
            },
          ],
          discount: "0",
          payments: [{ accountId: "acc-cash", amount: "2050" }],
        },
        { id: "u-1", name: "মালিক", role: "OWNER" },
        mockPrisma,
      ),
    ).rejects.toThrow("১.৫ আরএম তার");
  });

  it("prevents CASHIER from lowering price below set sale price", () => {
    expect(() =>
      computeSaleLines({
        items: [
          {
            productId: "p-wire",
            unitId: yardUnit.id,
            qty: "10",
            factor: "1",
            unitPrice: "20", // below set 22
            lineDiscount: "0",
            avgCost: "18.40",
            unit: yardUnit,
            setSalePrice: new Decimal("22.00"),
          },
        ],
        invoiceDiscount: "0",
        actorRole: "CASHIER",
      }),
    ).toThrow("ক্যাশিয়ার");
  });

  it("does not record cash change returned as income", () => {
    const accountsMap = new Map([
      [
        "acc-cash",
        { id: "acc-cash", name: "ক্যাশ", type: "CASH" as const, isActive: true },
      ],
      [
        "acc-bkash",
        {
          id: "acc-bkash",
          name: "বিকাশ",
          type: "MOBILE_BANKING" as const,
          isActive: true,
        },
      ],
    ]);

    // Total 1400; customer gives bKash 500 + Cash 1000 => change 100 returned from Cash
    const alloc = allocatePaymentTransactions({
      payments: [
        { accountId: "acc-bkash", amount: "500" },
        { accountId: "acc-cash", amount: "1000" },
      ],
      accountsMap,
      total: new Decimal("1400"),
    });

    expect(alloc.paid.toFixed(2)).toBe("1400.00");
    expect(alloc.change.toFixed(2)).toBe("100.00");
    expect(alloc.due.toFixed(2)).toBe("0.00");
    expect(alloc.recorded).toEqual([
      {
        accountId: "acc-bkash",
        accountName: "বিকাশ",
        recordedAmount: new Decimal("500"),
      },
      {
        accountId: "acc-cash",
        accountName: "ক্যাশ",
        recordedAmount: new Decimal("900"),
      },
    ]);
  });

  it("handles split payment ক্যাশ + বিকাশ + due and restores everything on cancel", async () => {
    const { state, mockPrisma } = createStatefulMockDb({
      stockQty: "500.000",
      avgCost: "18.40",
    });

    // Sell 1 coil @ 2050: Cash 1000 + bKash 500 => paid 1500, due 550
    const created = await createSale(
      {
        customerId: "cust-1",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "1",
            unitPrice: "2050",
            discount: "0",
          },
        ],
        discount: "0",
        payments: [
          { accountId: "acc-cash", amount: "1000" },
          { accountId: "acc-bkash", amount: "500" },
        ],
      },
      { id: "u-1", name: "মালিক", role: "OWNER" },
      mockPrisma,
    );

    expect(state.product.stockQty).toBe("400.000");
    expect(state.accounts.get("acc-cash")?.balance).toBe("1000.00");
    expect(state.accounts.get("acc-bkash")?.balance).toBe("500.00");
    expect(state.customer.balance).toBe("550.00");

    // Cancel sale -> restores stock 500, avgCost 18.40, Cash 0, bKash 0, customer balance 0
    await cancelSale(created.id, "ভুল মেমো", "u-1", mockPrisma);

    expect(state.sales[0]?.status).toBe("CANCELLED");
    expect(state.product.stockQty).toBe("500.000");
    expect(state.product.avgCost).toBe("18.40");
    expect(state.accounts.get("acc-cash")?.balance).toBe("0.00");
    expect(state.accounts.get("acc-bkash")?.balance).toBe("0.00");
    expect(state.customer.balance).toBe("0.00");
    expect(
      state.transactions.filter(
        (t) => t.direction === "OUT" && t.category === "REFUND",
      ),
    ).toHaveLength(2);
  });
});
