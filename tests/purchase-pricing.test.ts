import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import {
  applyMarkupAndRound,
  computeProfitPctOverCost,
  computePurchaseLinesLandedCost,
  computeUnitLandedCost,
} from "@/lib/purchase-pricing";
import {
  cancelPurchase,
  createPurchase,
  editPostedPurchase,
  SALE_PRICE_AUDIT_ACTION,
} from "@/lib/services/purchase";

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

function createPurchasePricingMockDb() {
  const productUnits = [
    {
      id: "pu-yard",
      productId: "p-wire",
      unitId: yardUnit.id,
      factor: new Decimal("1.000000"),
      salePrice: new Decimal("22.00"),
      purchasePrice: new Decimal("18.00"),
      unit: yardUnit,
    },
    {
      id: "pu-coil",
      productId: "p-wire",
      unitId: coilUnit.id,
      factor: new Decimal("100.000000"),
      salePrice: new Decimal("2050.00"),
      purchasePrice: new Decimal("1750.00"),
      unit: coilUnit,
    },
  ];

  const product = {
    id: "p-wire",
    name: "1.5 RM Wire",
    nameBn: "১.৫ আরএম তার",
    stockQty: new Decimal("300.000"),
    avgCost: new Decimal("18.00"),
    isActive: true,
    baseUnit: yardUnit,
    productUnits,
  };

  const supplier = {
    id: "sup-1",
    name: "ঢাকা ক্যাবলস",
    balance: new Decimal("0.00"),
    isActive: true,
  };

  const cashAccount = {
    id: "acc-cash",
    name: "ক্যাশ",
    balance: new Decimal("10000.00"),
    isActive: true,
  };

  const purchases: Array<Record<string, unknown>> = [];
  const purchaseItems: Array<Record<string, unknown>> = [];
  const revisions: Array<Record<string, unknown>> = [];
  const auditLogs: Array<Record<string, unknown>> = [];
  const transactions: Array<Record<string, unknown>> = [];

  const tx = {
    setting: {
      findFirst: vi.fn(async () => ({ purchasePrefix: "PUR" })),
    },
    supplier: {
      findUnique: vi.fn(async () => supplier),
      update: vi.fn(async ({ data }: { data: { balance: string } }) => {
        supplier.balance = new Decimal(data.balance);
        return supplier;
      }),
    },
    product: {
      findMany: vi.fn(async () => [product]),
      update: vi.fn(
        async ({ data }: { data: { stockQty: string; avgCost: string } }) => {
          product.stockQty = new Decimal(data.stockQty);
          product.avgCost = new Decimal(data.avgCost);
          return product;
        },
      ),
    },
    productUnit: {
      findMany: vi.fn(async () =>
        productUnits.map((pu) => ({
          ...pu,
          product: { name: product.name, nameBn: product.nameBn },
          unit: { nameBn: pu.unit.nameBn },
        })),
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { salePrice?: string; purchasePrice?: string };
        }) => {
          const target = productUnits.find((pu) => pu.id === where.id)!;
          if (data.salePrice !== undefined) {
            target.salePrice = new Decimal(data.salePrice);
          }
          if (data.purchasePrice !== undefined) {
            target.purchasePrice = new Decimal(data.purchasePrice);
          }
          return target;
        },
      ),
    },
    account: {
      findUnique: vi.fn(async () => cashAccount),
      update: vi.fn(async ({ data }: { data: { balance: string } }) => {
        cashAccount.balance = new Decimal(data.balance);
        return cashAccount;
      }),
    },
    purchase: {
      findFirst: vi.fn(async () => null),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const found = purchases.find((p) => p.id === where.id);
        if (!found) return null;
        return {
          ...found,
          supplier,
          returns: [],
          revisions: revisions.map((r, i) => ({ id: `rev-${i}`, version: i + 1 })),
          paymentAllocations: [],
          items: purchaseItems
            .filter((it) => it.purchaseId === where.id)
            .map((it) => ({
              ...it,
              product,
              unit: it.unitId === coilUnit.id ? coilUnit : yardUnit,
            })),
        };
      }),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          id: `pur-${purchases.length + 1}`,
          ...data,
          subtotal: new Decimal(data.subtotal as string),
          discount: new Decimal(data.discount as string),
          transportCost: new Decimal(data.transportCost as string),
          total: new Decimal(data.total as string),
          paid: new Decimal(data.paid as string),
          due: new Decimal(data.due as string),
        };
        purchases.push(row);
        return row;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const target = purchases.find((p) => p.id === where.id)!;
        Object.assign(target, data);
        return target;
      }),
    },
    purchaseItem: {
      createMany: vi.fn(async ({ data }: { data: Array<Record<string, unknown>> }) => {
        for (const item of data) {
          purchaseItems.push({
            ...item,
            qty: new Decimal(item.qty as string),
            factor: new Decimal(item.factor as string),
            qtyBase: new Decimal(item.qtyBase as string),
            unitPrice: new Decimal(item.unitPrice as string),
            lineTotal: new Decimal(item.lineTotal as string),
            costPerBase: new Decimal(item.costPerBase as string),
          });
        }
        return { count: data.length };
      }),
      deleteMany: vi.fn(async () => ({ count: 1 })),
    },
    purchaseRevision: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        revisions.push(data);
        return data;
      }),
    },
    stockMovement: { create: vi.fn(async ({ data }: { data: unknown }) => data) },
    transaction: {
      findMany: vi.fn(async () =>
        transactions
          .filter((t) => t.direction === "OUT" && t.status === "POSTED")
          .map((t) => ({ ...t, account: cashAccount })),
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row = {
          ...data,
          status: data.status ?? "POSTED",
          amount: new Decimal(data.amount as string),
        };
        transactions.push(row);
        return row;
      }),
    },
    auditLog: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        auditLogs.push(data);
        return data;
      }),
    },
  };

  const mockDb = {
    $transaction: vi.fn(async (cb: (client: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
  } as unknown as typeof db;

  return { mockDb, productUnits, auditLogs, revisions };
}

describe("Purchase sale-price helpers (landed cost, margin, quick-markup)", () => {
  it("computes landed cost & profit % accurately with transport cost (2 coils @ 1800 + 200 transport -> 19.00/yard, sale 22 -> 15.8%)", () => {
    const landed = computePurchaseLinesLandedCost({
      lines: [{ qty: "2", factor: "100", unitPrice: "1800" }],
      discount: "0",
      transportCost: "200",
    });
    expect(landed[0]!.costPerBase.toFixed(2)).toBe("19.00");

    const yardCost = computeUnitLandedCost(landed[0]!.costPerBase, "1");
    const coilCost = computeUnitLandedCost(landed[0]!.costPerBase, "100");
    expect(yardCost.toFixed(2)).toBe("19.00");
    expect(coilCost.toFixed(2)).toBe("1900.00");

    const yardMargin = computeProfitPctOverCost("22", yardCost);
    expect(yardMargin?.toFixed(1)).toBe("15.8");

    const belowCostMargin = computeProfitPctOverCost("17", yardCost);
    expect(belowCostMargin?.lt(0)).toBe(true);
  });

  it("applies +10%/+15%/+20% markup rounded to nearest ৳1 (<=500) or ৳5 (>500)", () => {
    // 19.00 * 1.15 = 21.85 -> 22
    expect(applyMarkupAndRound("19.00", 15).toFixed(0)).toBe("22");
    // 19.00 * 1.10 = 20.90 -> 21
    expect(applyMarkupAndRound("19.00", 10).toFixed(0)).toBe("21");
    // 1900.00 * 1.10 = 2090 (> 500 -> nearest 5) -> 2090
    expect(applyMarkupAndRound("1900.00", 10).toFixed(0)).toBe("2090");
    // 523.00 * 1.10 = 575.30 (> 500 -> nearest 5) -> 575
    expect(applyMarkupAndRound("523.00", 10).toFixed(0)).toBe("575");
    // 526.00 * 1.10 = 578.60 (> 500 -> nearest 5) -> 580
    expect(applyMarkupAndRound("526.00", 10).toFixed(0)).toBe("580");
  });
});

describe("Setting sale prices from purchase posting, draft, amend, and cancel", () => {
  it("posting a purchase with new গজ price 23 updates ProductUnit, last purchasePrice, and writes 'বিক্রয় মূল্য পরিবর্তন' audit log only for changed prices", async () => {
    const { mockDb, productUnits, auditLogs } = createPurchasePricingMockDb();

    const res = await createPurchase(
      {
        supplierId: "sup-1",
        date: "2026-12-20",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "2",
            unitPrice: "1800",
          },
        ],
        salePriceUpdates: [
          { productId: "p-wire", unitId: yardUnit.id, salePrice: "23" },
          { productId: "p-wire", unitId: coilUnit.id, salePrice: "2050" }, // unchanged
        ],
        discount: "0",
        transportCost: "200",
        paid: "3800",
        accountId: "acc-cash",
        status: "POSTED",
      },
      "user-owner",
      mockDb,
    );

    expect(res.status).toBe("POSTED");
    // গজ salePrice updated 22 -> 23
    expect(productUnits[0]!.salePrice.toFixed(2)).toBe("23.00");
    // কয়েল salePrice stayed 2050, and purchasePrice updated 1750 -> 1800
    expect(productUnits[1]!.salePrice.toFixed(2)).toBe("2050.00");
    expect(productUnits[1]!.purchasePrice.toFixed(2)).toBe("1800.00");

    // Only ONE "বিক্রয় মূল্য পরিবর্তন" audit log (for গজ; কয়েল didn't change)
    const priceAudits = auditLogs.filter(
      (a) => a.action === SALE_PRICE_AUDIT_ACTION,
    );
    expect(priceAudits).toHaveLength(1);
    expect(priceAudits[0]!.entity).toBe("Product");
    expect(priceAudits[0]!.entityId).toBe("p-wire");
    expect((priceAudits[0]!.before as Record<string, unknown>).salePrice).toBe(
      "22.00",
    );
    expect((priceAudits[0]!.after as Record<string, unknown>).salePrice).toBe(
      "23.00",
    );
    expect((priceAudits[0]!.after as Record<string, unknown>).invoiceNo).toBe(
      res.invoiceNo,
    );
  });

  it("DRAFT purchase does NOT update ProductUnit salePrice or purchasePrice", async () => {
    const { mockDb, productUnits, auditLogs } = createPurchasePricingMockDb();

    const res = await createPurchase(
      {
        supplierId: "sup-1",
        date: "2026-12-20",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "2",
            unitPrice: "1850",
          },
        ],
        salePriceUpdates: [
          { productId: "p-wire", unitId: yardUnit.id, salePrice: "25" },
        ],
        discount: "0",
        transportCost: "0",
        paid: "0",
        status: "DRAFT",
      },
      "user-owner",
      mockDb,
    );

    expect(res.status).toBe("DRAFT");
    expect(productUnits[0]!.salePrice.toFixed(2)).toBe("22.00");
    expect(productUnits[1]!.purchasePrice.toFixed(2)).toBe("1750.00");
    expect(
      auditLogs.filter((a) => a.action === SALE_PRICE_AUDIT_ACTION),
    ).toHaveLength(0);
  });

  it("amending a purchase records priceChanges in revision snapshot, and cancelling never rolls prices back", async () => {
    const { mockDb, productUnits, revisions } = createPurchasePricingMockDb();

    const created = await createPurchase(
      {
        supplierId: "sup-1",
        date: "2026-12-20",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "2",
            unitPrice: "1800",
          },
        ],
        salePriceUpdates: [
          { productId: "p-wire", unitId: yardUnit.id, salePrice: "23" },
        ],
        discount: "0",
        transportCost: "0",
        paid: "3600",
        accountId: "acc-cash",
        status: "POSTED",
      },
      "user-owner",
      mockDb,
    );

    expect(productUnits[0]!.salePrice.toFixed(2)).toBe("23.00");

    // Amend purchase and bump গজ price to 24
    await editPostedPurchase(
      {
        id: created.id,
        supplierId: "sup-1",
        date: "2026-12-20",
        items: [
          {
            productId: "p-wire",
            unitId: coilUnit.id,
            qty: "2",
            unitPrice: "1900",
          },
        ],
        salePriceUpdates: [
          { productId: "p-wire", unitId: yardUnit.id, salePrice: "24" },
        ],
        discount: "0",
        transportCost: "0",
        paid: "3800",
        accountId: "acc-cash",
        reason: "দাম সমন্বয়",
      },
      "user-owner",
      mockDb,
    );

    expect(productUnits[0]!.salePrice.toFixed(2)).toBe("24.00");
    expect(revisions).toHaveLength(1);
    const snap = revisions[0]!.snapshot as {
      priceChanges?: Array<{ oldPrice: string | null; newPrice: string }>;
    };
    expect(snap.priceChanges).toHaveLength(1);
    expect(snap.priceChanges![0]!.oldPrice).toBe("23.00");
    expect(snap.priceChanges![0]!.newPrice).toBe("24.00");

    // Cancel purchase -> salePrice MUST remain 24.00 (never rolled back automatically)
    await cancelPurchase(created.id, "ভুল এন্ট্রি", "user-owner", mockDb);
    expect(productUnits[0]!.salePrice.toFixed(2)).toBe("24.00");
  });
});
