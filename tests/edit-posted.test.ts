import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import { editPostedPurchase } from "@/lib/services/purchase";
import {
  CASHIER_EDIT_WINDOW_MS,
  editPostedSale,
  isSaleEditAllowedForActor,
} from "@/lib/services/sale";

const pieceUnit = {
  id: "u-piece",
  name: "piece",
  nameBn: "পিস",
  dimension: "COUNT" as const,
  allowFraction: false,
};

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

function createSaleEditMockDb(opts?: {
  saleCreatedAt?: Date;
  hasReturn?: boolean;
  allocatedLater?: string;
}) {
  const createdAt = opts?.saleCreatedAt ?? new Date();
  const allocatedLater = opts?.allocatedLater
    ? [{ id: "alloc-1", amount: new Decimal(opts.allocatedLater) }]
    : [];

  const products = new Map([
    [
      "prod-a",
      {
        id: "prod-a",
        name: "Product A",
        nameBn: "পণ্য ক",
        baseUnitId: pieceUnit.id,
        stockQty: new Decimal("90.000"), // started 100, 10 sold
        avgCost: new Decimal("100.00"),
        isActive: true,
        baseUnit: pieceUnit,
        productUnits: [
          {
            unitId: pieceUnit.id,
            factor: new Decimal("1.000000"),
            salePrice: new Decimal("150.00"),
            unit: pieceUnit,
          },
        ],
      },
    ],
    [
      "prod-b",
      {
        id: "prod-b",
        name: "Product B",
        nameBn: "পণ্য খ",
        baseUnitId: pieceUnit.id,
        stockQty: new Decimal("50.000"),
        avgCost: new Decimal("200.00"),
        isActive: true,
        baseUnit: pieceUnit,
        productUnits: [
          {
            unitId: pieceUnit.id,
            factor: new Decimal("1.000000"),
            salePrice: new Decimal("250.00"),
            unit: pieceUnit,
          },
        ],
      },
    ],
  ]);

  const customers = new Map([
    [
      "cust-1",
      {
        id: "cust-1",
        name: "করিম",
        phone: "01711111111",
        address: "ঢাকা",
        balance: new Decimal("500.00"), // old sale total 1500, paid 1000, due 500
        isWalkIn: false,
        isActive: true,
      },
    ],
  ]);

  const accounts = new Map([
    [
      "acc-cash",
      {
        id: "acc-cash",
        name: "ক্যাশ",
        type: "CASH" as const,
        balance: new Decimal("1000.00"),
        isActive: true,
      },
    ],
  ]);

  const state = {
    sale: {
      id: "sale-1",
      invoiceNo: "INV-20261220-0001",
      customerId: "cust-1",
      createdById: "user-cashier",
      createdAt,
      date: createdAt,
      subtotal: new Decimal("1500.00"),
      discount: new Decimal("0.00"),
      total: new Decimal("1500.00"),
      paid: new Decimal(opts?.allocatedLater ? String(1000 + Number(opts.allocatedLater)) : "1000.00"),
      due: new Decimal(opts?.allocatedLater ? String(500 - Number(opts.allocatedLater)) : "500.00"),
      costTotal: new Decimal("1000.00"),
      grossProfit: new Decimal("500.00"),
      status: "POSTED" as const,
      note: null as string | null,
      items: [
        {
          id: "si-1",
          productId: "prod-a",
          unitId: pieceUnit.id,
          qty: new Decimal("10.000"),
          factor: new Decimal("1.000000"),
          qtyBase: new Decimal("10.000"),
          unitPrice: new Decimal("150.00"),
          discount: new Decimal("0.00"),
          lineTotal: new Decimal("1500.00"),
          costPerBase: new Decimal("100.00"),
          costTotal: new Decimal("1000.00"),
        },
      ],
    },
    stockMovements: [] as Array<Record<string, unknown>>,
    transactions: [
      {
        id: "txn-old-1",
        accountId: "acc-cash",
        direction: "IN",
        amount: new Decimal("1000.00"),
        category: "SALE",
        status: "POSTED",
        refType: "SALE",
        refId: "sale-1",
        partyType: "CUSTOMER",
        partyId: "cust-1",
        createdAt,
      },
    ] as Array<Record<string, unknown>>,
    revisions: [] as Array<Record<string, unknown>>,
    audits: [] as Array<Record<string, unknown>>,
    products,
    customers,
    accounts,
  };

  const tx = {
    setting: {
      findFirst: vi.fn(async () => ({
        allowNegativeStock: false,
        cashierMaxDiscountPct: new Decimal("5.00"),
      })),
    },
    sale: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        if (where.id !== state.sale.id) return null;
        return {
          ...state.sale,
          customer: customers.get(state.sale.customerId)!,
          createdBy: { id: "user-cashier", name: "রহিম ক্যাশিয়ার" },
          returns: opts?.hasReturn ? [{ id: "ret-1" }] : [],
          revisions: state.revisions.map((r, i) => ({ id: `rev-${i}`, version: i + 1 })),
          paymentAllocations: allocatedLater,
          items: state.sale.items.map((it) => ({
            ...it,
            product: products.get(it.productId)!,
            unit: pieceUnit,
          })),
        };
      }),
      update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.sale.customerId = data.customerId as string;
        state.sale.total = new Decimal(data.total as string);
        state.sale.paid = new Decimal(data.paid as string);
        state.sale.due = new Decimal(data.due as string);
        state.sale.subtotal = new Decimal(data.subtotal as string);
        state.sale.discount = new Decimal(data.discount as string);
        state.sale.costTotal = new Decimal(data.costTotal as string);
        state.sale.grossProfit = new Decimal(data.grossProfit as string);
        return state.sale;
      }),
    },
    saleItem: {
      deleteMany: vi.fn(async () => ({ count: state.sale.items.length })),
    },
    saleRevision: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.revisions.push(data);
        return data;
      }),
    },
    customer: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        customers.get(where.id) ?? null,
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { balance: string };
        }) => {
          const c = customers.get(where.id)!;
          c.balance = new Decimal(data.balance);
          return c;
        },
      ),
    },
    product: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in
          .map((id) => products.get(id))
          .filter((p): p is NonNullable<typeof p> => Boolean(p)),
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { stockQty: string; avgCost: string };
        }) => {
          const p = products.get(where.id)!;
          p.stockQty = new Decimal(data.stockQty);
          p.avgCost = new Decimal(data.avgCost);
          return p;
        },
      ),
    },
    account: {
      findMany: vi.fn(async ({ where }: { where: { id: { in: string[] } } }) =>
        where.id.in
          .map((id) => accounts.get(id))
          .filter((a): a is NonNullable<typeof a> => Boolean(a)),
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { balance: string };
        }) => {
          const a = accounts.get(where.id)!;
          a.balance = new Decimal(data.balance);
          return a;
        },
      ),
    },
    stockMovement: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.stockMovements.push(data);
        return data;
      }),
    },
    transaction: {
      findMany: vi.fn(async ({ where }: { where: { refType: string } }) =>
        state.transactions
          .filter((t) => t.refType === where.refType && t.status === "POSTED")
          .map((t) => ({
            ...t,
            account: accounts.get(t.accountId as string)!,
          })),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.transactions.push(data);
        return data;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        state.audits.push(data);
        return data;
      }),
    },
  };

  const mockDb = {
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  } as unknown as typeof db;

  return { mockDb, state };
}

describe("Edit posted sales & purchases", () => {
  it("amending a sale replacing Product A with Product B restores A stock, reduces B stock, updates Cash & Customer balance, and saves SaleRevision", async () => {
    const { mockDb, state } = createSaleEditMockDb();

    // Original sale: 10 x Product A @ 150 = 1500, paid 1000 Cash, due 500
    // Amended sale: 4 x Product B @ 250 = 1000, paid 800 Cash, due 200
    const updated = await editPostedSale(
      {
        id: "sale-1",
        customerId: "cust-1",
        items: [
          {
            productId: "prod-b",
            unitId: pieceUnit.id,
            qty: "4",
            unitPrice: "250",
            discount: "0",
          },
        ],
        discount: "0",
        payments: [{ accountId: "acc-cash", amount: "800" }],
        note: "সংশোধিত",
        reason: "ভুল পণ্য পরিবর্তন করা হয়েছে",
      },
      { id: "user-owner", name: "মালিক", role: "OWNER" },
      mockDb,
    );

    // Same invoice number & marked revised
    expect(updated.invoiceNo).toBe("INV-20261220-0001");
    expect(updated.isRevised).toBe(true);
    expect(updated.total).toBe("1000.00");
    expect(updated.paid).toBe("800.00");
    expect(updated.due).toBe("200.00");

    // Product A stock restored: 90 + 10 = 100
    expect(state.products.get("prod-a")!.stockQty.toFixed(3)).toBe("100.000");
    // Product B stock reduced: 50 - 4 = 46
    expect(state.products.get("prod-b")!.stockQty.toFixed(3)).toBe("46.000");

    // Cash balance: 1000 - 1000 (reversal) + 800 (new) = 800
    expect(state.accounts.get("acc-cash")!.balance.toFixed(2)).toBe("800.00");

    // Customer due balance: 500 - 500 (old due) + 200 (new due) = 200
    expect(state.customers.get("cust-1")!.balance.toFixed(2)).toBe("200.00");

    // Amend stock movements written (reversal + new)
    expect(state.stockMovements).toHaveLength(2);
    expect(state.stockMovements[0]?.refType).toBe("SALE_AMEND_REVERSAL");
    expect(state.stockMovements[1]?.refType).toBe("SALE_AMEND");

    // Revision snapshot saved
    expect(state.revisions).toHaveLength(1);
    expect(state.revisions[0]?.version).toBe(1);
    expect(state.revisions[0]?.reason).toBe("ভুল পণ্য পরিবর্তন করা হয়েছে");
  });

  it("blocks sale edit if it has returns or if new total < already-received due payments", async () => {
    const withReturn = createSaleEditMockDb({ hasReturn: true });
    await expect(
      editPostedSale(
        {
          id: "sale-1",
          customerId: "cust-1",
          items: [
            {
              productId: "prod-a",
              unitId: pieceUnit.id,
              qty: "5",
              unitPrice: "150",
            },
          ],
          payments: [],
          reason: "টেস্ট",
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        withReturn.mockDb,
      ),
    ).rejects.toThrow(/ফেরত/);

    // Sale already has 400 paid via বাকি আদায় -> reducing total to 300 must fail
    const withAlloc = createSaleEditMockDb({ allocatedLater: "400.00" });
    await expect(
      editPostedSale(
        {
          id: "sale-1",
          customerId: "cust-1",
          items: [
            {
              productId: "prod-a",
              unitId: pieceUnit.id,
              qty: "2",
              unitPrice: "150",
            },
          ],
          payments: [],
          reason: "দাম কমানো",
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        withAlloc.mockDb,
      ),
    ).rejects.toThrow(/বাকি আদায়/);
  });

  it("enforces CASHIER 30-minute & ownership & zero-payment rules on posted sale edit", () => {
    const now = new Date("2026-12-20T12:00:00Z");
    const tenMinAgo = new Date(now.getTime() - 10 * 60 * 1000);
    const fortyMinAgo = new Date(now.getTime() - CASHIER_EDIT_WINDOW_MS - 600_000);

    // Own sale within 30 min -> allowed
    expect(
      isSaleEditAllowedForActor(
        {
          status: "POSTED",
          createdById: "c1",
          createdAt: tenMinAgo,
          returnCount: 0,
          postedAllocationCount: 0,
        },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(true);

    // After 30 min -> blocked for CASHIER, allowed for MANAGER
    expect(
      isSaleEditAllowedForActor(
        {
          status: "POSTED",
          createdById: "c1",
          createdAt: fortyMinAgo,
          returnCount: 0,
          postedAllocationCount: 0,
        },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(false);

    expect(
      isSaleEditAllowedForActor(
        {
          status: "POSTED",
          createdById: "c1",
          createdAt: fortyMinAgo,
          returnCount: 0,
          postedAllocationCount: 0,
        },
        { id: "m1", role: "MANAGER" },
        now,
      ).allowed,
    ).toBe(true);

    // Payment allocation exists -> blocked for CASHIER
    expect(
      isSaleEditAllowedForActor(
        {
          status: "POSTED",
          createdById: "c1",
          createdAt: tenMinAgo,
          returnCount: 0,
          postedAllocationCount: 1,
        },
        { id: "c1", role: "CASHIER" },
        now,
      ).allowed,
    ).toBe(false);
  });

  it("amends a posted purchase, recomputes avgCost & balances, saves PurchaseRevision, and blocks negative stock", async () => {
    const prod = {
      id: "p-wire",
      name: "1.5 RM Wire",
      nameBn: "১.৫ আরএম তার",
      stockQty: new Decimal("200.000"), // 2 coils bought
      avgCost: new Decimal("19.00"),
      isActive: true,
      productUnits: [
        { unitId: yardUnit.id, factor: new Decimal("1.000000"), unit: yardUnit },
        { unitId: coilUnit.id, factor: new Decimal("100.000000"), unit: coilUnit },
      ],
    };
    const sup = {
      id: "sup-1",
      name: "ঢাকা ক্যাবলস",
      balance: new Decimal("1800.00"), // total 3800, paid 2000, due 1800
      isActive: true,
    };
    const cash = {
      id: "acc-cash",
      name: "ক্যাশ",
      balance: new Decimal("8000.00"),
    };
    const revisions: Array<Record<string, unknown>> = [];
    const movements: Array<Record<string, unknown>> = [];

    const tx = {
      purchase: {
        findUnique: vi.fn(async () => ({
          id: "pur-1",
          invoiceNo: "PUR-202612-0001",
          supplierId: "sup-1",
          date: new Date("2026-12-20T06:00:00Z"),
          subtotal: new Decimal("3600.00"),
          discount: new Decimal("0.00"),
          transportCost: new Decimal("200.00"),
          total: new Decimal("3800.00"),
          paid: new Decimal("2000.00"),
          due: new Decimal("1800.00"),
          status: "POSTED",
          note: null,
          supplier: sup,
          returns: [],
          revisions: [],
          paymentAllocations: [],
          items: [
            {
              id: "pi-1",
              productId: "p-wire",
              unitId: coilUnit.id,
              qty: new Decimal("2.000"),
              factor: new Decimal("100.000000"),
              qtyBase: new Decimal("200.000"),
              unitPrice: new Decimal("1800.00"),
              lineTotal: new Decimal("3600.00"),
              costPerBase: new Decimal("19.00"),
              product: prod,
              unit: coilUnit,
            },
          ],
        })),
        update: vi.fn(async () => ({ id: "pur-1" })),
      },
      supplier: {
        findUnique: vi.fn(async () => sup),
        update: vi.fn(async ({ data }: { data: { balance: string } }) => {
          sup.balance = new Decimal(data.balance);
          return sup;
        }),
      },
      product: {
        findMany: vi.fn(async () => [prod]),
        update: vi.fn(
          async ({ data }: { data: { stockQty: string; avgCost: string } }) => {
            prod.stockQty = new Decimal(data.stockQty);
            prod.avgCost = new Decimal(data.avgCost);
            return prod;
          },
        ),
      },
      account: {
        findUnique: vi.fn(async () => cash),
        update: vi.fn(async ({ data }: { data: { balance: string } }) => {
          cash.balance = new Decimal(data.balance);
          return cash;
        }),
      },
      transaction: {
        findMany: vi.fn(async () => [
          {
            id: "ptxn-1",
            accountId: "acc-cash",
            amount: new Decimal("2000.00"),
            account: cash,
          },
        ]),
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => data),
      },
      stockMovement: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          movements.push(data);
          return data;
        }),
      },
      purchaseItem: { deleteMany: vi.fn(async () => ({ count: 1 })) },
      purchaseRevision: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          revisions.push(data);
          return data;
        }),
      },
      auditLog: { create: vi.fn(async () => ({})) },
    };

    const mockDb = {
      $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
        cb(tx),
      ),
    } as unknown as typeof db;

    // Amend to 3 coils @ 2000 + transport 0 = 6000, paid 3000, due 3000
    const res = await editPostedPurchase(
      {
        id: "pur-1",
        supplierId: "sup-1",
        date: "2026-12-20",
        items: [{ productId: "p-wire", unitId: coilUnit.id, qty: "3", unitPrice: "2000" }],
        discount: "0",
        transportCost: "0",
        paid: "3000",
        accountId: "acc-cash",
        reason: "১ কয়েল বেশি এসেছে ও দর আপডেট",
      },
      "user-owner",
      mockDb,
    );

    expect(res.invoiceNo).toBe("PUR-202612-0001");
    expect(prod.stockQty.toFixed(3)).toBe("300.000");
    expect(prod.avgCost.toFixed(2)).toBe("20.00");
    // Cash: 8000 + 2000 (rev) - 3000 (new) = 7000
    expect(cash.balance.toFixed(2)).toBe("7000.00");
    // Supplier: 1800 - 1800 (old due) + 3000 (new due) = 3000
    expect(sup.balance.toFixed(2)).toBe("3000.00");
    expect(revisions).toHaveLength(1);
    expect(movements[0]?.refType).toBe("PURCHASE_AMEND_REVERSAL");
    expect(movements[1]?.refType).toBe("PURCHASE_AMEND");

    // Now simulate stock dropped to 50 (150 already sold), trying to reduce purchase qty to 1 coil (100) -> 50 - 200 + 100 = -50 -> BLOCKED
    prod.stockQty = new Decimal("50.000");
    await expect(
      editPostedPurchase(
        {
          id: "pur-1",
          supplierId: "sup-1",
          date: "2026-12-20",
          items: [{ productId: "p-wire", unitId: coilUnit.id, qty: "1", unitPrice: "1800" }],
          discount: "0",
          transportCost: "0",
          paid: "1000",
          accountId: "acc-cash",
          reason: "কমিয়ে দেখা",
        },
        "user-owner",
        mockDb,
      ),
    ).rejects.toThrow(/নেগেটিভ/);
  });
});
