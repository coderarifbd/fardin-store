import { describe, expect, it, vi } from "vitest";
import type { db } from "@/lib/db";
import {
  cleanupDuplicateProducts,
  computeOpeningStock,
  createProduct,
  findDuplicateProducts,
  formatProductSku,
  nextProductSku,
  resolveProductUnits,
  type UnitMeta,
} from "@/lib/services/product";
import { formatStock, standardFactor } from "@/lib/units";

const meter: UnitMeta = {
  id: "u-meter",
  name: "meter",
  nameBn: "মিটার",
  symbol: "m",
  dimension: "LENGTH",
  toStandard: "1",
  isStandard: true,
  allowFraction: true,
};

const foot: UnitMeta = {
  id: "u-foot",
  name: "foot",
  nameBn: "ফুট",
  symbol: "ft",
  dimension: "LENGTH",
  toStandard: "0.3048",
  isStandard: true,
  allowFraction: true,
};

const yard: UnitMeta = {
  id: "u-yard",
  name: "yard",
  nameBn: "গজ",
  symbol: "yd",
  dimension: "LENGTH",
  toStandard: "0.9144",
  isStandard: true,
  allowFraction: true,
};

const coil: UnitMeta = {
  id: "u-coil",
  name: "coil",
  nameBn: "কয়েল",
  symbol: "coil",
  dimension: "PACK",
  toStandard: "1",
  isStandard: false,
  allowFraction: false,
};

const piece: UnitMeta = {
  id: "u-piece",
  name: "piece",
  nameBn: "পিস",
  symbol: "pcs",
  dimension: "COUNT",
  toStandard: "1",
  isStandard: true,
  allowFraction: false,
};

/**
 * Atomic in-memory counter simulator matching PostgreSQL row-level locking
 * on `counters(key = 'product_sku')`.
 */
function createAtomicCounterMock(
  existingProducts: Array<{ sku: string; isActive?: boolean }> = [],
  initialCounterValue?: number,
) {
  const counters = new Map<string, number>();
  if (initialCounterValue !== undefined) {
    counters.set("product_sku", initialCounterValue);
  }
  const products = [...existingProducts];
  let idSeq = 1;

  const counterOps = {
    findUnique: async ({ where }: { where: { key: string } }) => {
      const val = counters.get(where.key);
      return val === undefined ? null : { value: val };
    },
    update: async ({
      where,
      data,
    }: {
      where: { key: string };
      data: { value: { increment: number } };
    }) => {
      const prev = counters.get(where.key) ?? 0;
      const next = prev + data.value.increment;
      counters.set(where.key, next);
      return { value: next };
    },
    upsert: async ({
      where,
      create,
      update,
    }: {
      where: { key: string };
      create: { key: string; value: number };
      update: { value: { increment: number } };
    }) => {
      if (counters.has(where.key)) {
        const next = counters.get(where.key)! + update.value.increment;
        counters.set(where.key, next);
        return { value: next };
      }
      counters.set(where.key, create.value);
      return { value: create.value };
    },
  };

  const tx = {
    counter: counterOps,
    product: {
      findMany: async () => products.map((p) => ({ sku: p.sku })),
      create: async ({ data }: { data: { sku: string; name: string; nameBn: string | null; baseUnitId: string } }) => {
        const rec = { id: `prod-${idSeq++}`, ...data };
        products.push({ sku: data.sku, isActive: true });
        return rec;
      },
    },
    productUnit: { createMany: vi.fn().mockResolvedValue({ count: 1 }) },
    stockMovement: { create: vi.fn().mockResolvedValue({ id: "sm-1" }) },
    auditLog: { create: vi.fn().mockResolvedValue({ id: "al-1" }) },
  };

  const client = {
    product: {
      findUnique: vi.fn().mockResolvedValue(null),
      findMany: tx.product.findMany,
    },
    unit: {
      findMany: vi.fn().mockResolvedValue([yard, meter, foot, coil, piece]),
    },
    $transaction: async <T>(cb: (c: typeof tx) => Promise<T>) => cb(tx),
  } as unknown as typeof db;

  return { client, tx, counters, products };
}

describe("product opening stock, yard base conversions & formatStock", () => {
  it("computes standard factors on a গজ base and a মিটার base", () => {
    expect(standardFactor(meter, yard).toFixed(5)).toBe("1.09361");
    expect(standardFactor(foot, yard).toFixed(5)).toBe("0.33333");
    expect(standardFactor(yard, meter).toString()).toBe("0.9144");
  });

  it("computes opening stock 3 কয়েল (factor 100) at 1800/coil as 300 গজ and avgCost 18 per গজ", () => {
    const result = computeOpeningStock({
      qty: 3,
      unit: coil,
      factor: 100,
      costPerUnit: 1800,
    });

    expect(result.qtyBase.toString()).toBe("300");
    expect(result.costPerBase.toFixed(2)).toBe("18.00");
  });

  it("formats 285 গজ with 100 গজ coil as ২ কয়েল + ৮৫ গজ", () => {
    const wireUnits = [
      { factor: 100, unit: { nameBn: "কয়েল", dimension: "PACK" } },
      { factor: 1, unit: { nameBn: "গজ", dimension: "LENGTH" } },
    ];
    expect(formatStock(285, wireUnits)).toBe("২ কয়েল + ৮৫ গজ");
  });

  it("rejects fractional opening stock on non-fraction units (piece)", () => {
    expect(() =>
      computeOpeningStock({
        qty: 2.5,
        unit: piece,
        factor: 1,
        costPerUnit: 100,
      }),
    ).toThrow();
  });

  it("rejects incompatible non-PACK unit dimensions on a product", () => {
    const unitsMap = new Map<string, UnitMeta>([
      [yard.id, yard],
      [piece.id, piece],
    ]);

    expect(() =>
      resolveProductUnits(
        yard,
        [
          {
            unitId: yard.id,
            factor: "1",
            isDefaultSale: true,
            isDefaultPurchase: true,
          },
          {
            unitId: piece.id,
            factor: "1",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
        ],
        unitsMap,
      ),
    ).toThrow();
  });

  it("createProduct with 3 কয়েল (factor 100) at 1800/coil stores auto SKU P-0001, stockQty 300 গজ, avgCost 18/গজ, and OPENING movement", async () => {
    const productCreate = vi.fn().mockImplementation(async ({ data }) => ({
      id: "prod-1",
      sku: data.sku,
      name: data.name,
      nameBn: data.nameBn,
      baseUnitId: data.baseUnitId,
    }));
    const productUnitCreateMany = vi.fn().mockResolvedValue({ count: 4 });
    const stockMovementCreate = vi.fn().mockResolvedValue({ id: "sm-1" });
    const auditLogCreate = vi.fn().mockResolvedValue({ id: "al-1" });

    const mockTx = {
      counter: {
        findUnique: vi.fn().mockResolvedValue(null),
        upsert: vi.fn().mockResolvedValue({ value: 1 }),
        update: vi.fn(),
      },
      product: {
        findMany: vi.fn().mockResolvedValue([]),
        create: productCreate,
      },
      productUnit: { createMany: productUnitCreateMany },
      stockMovement: { create: stockMovementCreate },
      auditLog: { create: auditLogCreate },
    };

    const mockPrisma = {
      product: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      unit: {
        findMany: vi.fn().mockResolvedValue([yard, meter, foot, coil]),
      },
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as typeof db;

    const created = await createProduct(
      {
        name: "1.5 RM Wire",
        nameBn: "১.৫ আরএম তার",
        barcode: "",
        categoryId: "cat-1",
        brandId: "brand-1",
        baseUnitId: yard.id,
        minStock: "50",
        units: [
          {
            unitId: yard.id,
            factor: "1",
            salePrice: "22",
            purchasePrice: "18",
            isDefaultSale: true,
            isDefaultPurchase: false,
          },
          {
            unitId: meter.id,
            factor: "1.093613",
            salePrice: "",
            purchasePrice: "",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
          {
            unitId: foot.id,
            factor: "0.333333",
            salePrice: "",
            purchasePrice: "",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
          {
            unitId: coil.id,
            factor: "100",
            salePrice: "2050",
            purchasePrice: "1800",
            isDefaultSale: false,
            isDefaultPurchase: true,
          },
        ],
        hasOpeningStock: true,
        openingStock: {
          qty: "3",
          unitId: coil.id,
          costPerUnit: "1800",
        },
      },
      "owner-1",
      mockPrisma,
    );

    expect(created.sku).toBe("P-0001");
    expect(created.stockQty).toBe("300");
    expect(created.avgCost).toBe("18.00");

    expect(productCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sku: "P-0001",
        baseUnitId: yard.id,
        stockQty: "300.000",
        avgCost: "18.00",
      }),
    });

    expect(stockMovementCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        productId: "prod-1",
        type: "OPENING",
        qtyBase: "300.000",
        costPerBase: "18.00",
        balanceAfter: "300.000",
        createdById: "owner-1",
      }),
    });

    expect(auditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "owner-1",
        action: "PRODUCT_CREATE",
        entity: "Product",
        entityId: "prod-1",
      }),
    });
  });
});

describe("automatic server-side product SKU counter", () => {
  it("formats SKUs with 4-digit zero padding and grows naturally past 9999", () => {
    expect(formatProductSku(1)).toBe("P-0001");
    expect(formatProductSku(5)).toBe("P-0005");
    expect(formatProductSku(9999)).toBe("P-9999");
    expect(formatProductSku(10000)).toBe("P-10000");
  });

  it("allocates P-0005 immediately after existing P-0004 (even if P-0004 is deactivated)", async () => {
    const mock = createAtomicCounterMock([
      { sku: "P-0001", isActive: true },
      { sku: "P-0004", isActive: false },
    ]);

    const next = await nextProductSku(mock.tx as never);
    expect(next).toBe("P-0005");
    const afterNext = await nextProductSku(mock.tx as never);
    expect(afterNext).toBe("P-0006");
  });

  it("5 parallel createProduct calls receive 5 unique sequential SKUs", async () => {
    const mock = createAtomicCounterMock(
      [{ sku: "P-0004", isActive: true }],
      4,
    );

    const makeInput = (idx: number) => ({
      name: `Parallel Item ${idx}`,
      nameBn: `পণ্য ${idx}`,
      barcode: "",
      categoryId: "cat-1",
      brandId: "",
      baseUnitId: piece.id,
      minStock: "5",
      units: [
        {
          unitId: piece.id,
          factor: "1",
          salePrice: "100",
          purchasePrice: "80",
          isDefaultSale: true,
          isDefaultPurchase: true,
        },
      ],
      hasOpeningStock: false,
    });

    const results = await Promise.all([
      createProduct(makeInput(1), "owner-1", mock.client),
      createProduct(makeInput(2), "owner-1", mock.client),
      createProduct(makeInput(3), "owner-1", mock.client),
      createProduct(makeInput(4), "owner-1", mock.client),
      createProduct(makeInput(5), "owner-1", mock.client),
    ]);

    const skus = results.map((r) => r.sku).sort();
    expect(new Set(skus).size).toBe(5);
    expect(skus).toEqual(["P-0005", "P-0006", "P-0007", "P-0008", "P-0009"]);
  });
});

describe("Duplicate product detection & safe cleanup", () => {
  it("groups exact name+brand duplicates, keeps original with stock, blocks active duplicates, and ignores different brands", async () => {
    const now = new Date("2026-12-20T00:00:00Z");
    const mockRows = [
      {
        id: "id-1",
        sku: "P-0001",
        name: "Helogen LED Flashlight 100w Tin",
        nameBn: "হ্যালোজেন এল এই এডি ফ্ল্যাশলাইট ১০০ ওয়াট - (টিন)",
        stockQty: "12.000",
        isActive: true,
        createdAt: now,
        brand: { name: "LOCAL" },
        category: { name: "লাইট" },
        baseUnit: { nameBn: "পিস" },
        _count: { saleItems: 0, purchaseItems: 1, stockMovements: 1 },
      },
      {
        id: "id-69",
        sku: "P-0069",
        name: "  helogen   led flashlight 100w tin ",
        nameBn: "হ্যালোজেন এল এই এডি ফ্ল্যাশলাইট ১০০ ওয়াট - (টিন)",
        stockQty: "0.000",
        isActive: true,
        createdAt: new Date("2026-12-21T00:00:00Z"),
        brand: { name: "local" },
        category: { name: "লাইট" },
        baseUnit: { nameBn: "পিস" },
        _count: { saleItems: 0, purchaseItems: 0, stockMovements: 0 },
      },
      {
        id: "id-70",
        sku: "P-0070",
        name: "Helogen LED Flashlight 100w Tin",
        nameBn: "হ্যালোজেন ফ্ল্যাশলাইট",
        stockQty: "2.000",
        isActive: true,
        createdAt: new Date("2026-12-21T01:00:00Z"),
        brand: { name: "LOCAL" },
        category: { name: "লাইট" },
        baseUnit: { nameBn: "পিস" },
        _count: { saleItems: 1, purchaseItems: 0, stockMovements: 1 },
      },
      // Different brand with identical name must NOT be flagged as duplicate
      {
        id: "id-99",
        sku: "P-0099",
        name: "Helogen LED Flashlight 100w Tin",
        nameBn: "সুপারস্টার ফ্ল্যাশলাইট",
        stockQty: "0.000",
        isActive: true,
        createdAt: now,
        brand: { name: "SUPERSTAR" },
        category: { name: "লাইট" },
        baseUnit: { nameBn: "পিস" },
        _count: { saleItems: 0, purchaseItems: 0, stockMovements: 0 },
      },
    ];

    const mockPrisma = {
      product: {
        findMany: vi.fn().mockResolvedValue(mockRows),
      },
    } as unknown as typeof db;

    const report = await findDuplicateProducts(mockPrisma);
    expect(report.totalProducts).toBe(4);
    expect(report.groupCount).toBe(1);
    expect(report.totalDuplicateRows).toBe(2);
    expect(report.safeDeletableCount).toBe(1);
    expect(report.unsafeCount).toBe(1);

    const group = report.groups[0]!;
    expect(group.keeper.sku).toBe("P-0001");
    const p69 = group.duplicates.find((d) => d.sku === "P-0069")!;
    const p70 = group.duplicates.find((d) => d.sku === "P-0070")!;
    expect(p69.canDelete).toBe(true);
    expect(p69.blockedReason).toBeNull();
    expect(p70.canDelete).toBe(false);
    expect(p70.blockedReason).toContain("স্টক আছে");
  });

  it("cleanupDuplicateProducts deletes only 0-stock/0-movement duplicates, preserves at least 1 copy, and writes audit log", async () => {
    const dbProducts = [
      {
        id: "id-1",
        sku: "P-0001",
        name: "Helogen LED Flashlight 100w Tin",
        stockQty: "0.000",
        brand: { name: "LOCAL" },
        hasActivity: false,
      },
      {
        id: "id-69",
        sku: "P-0069",
        name: "Helogen LED Flashlight 100w Tin",
        stockQty: "0.000",
        brand: { name: "LOCAL" },
        hasActivity: false,
      },
    ];

    const deletedUnitWhere: string[][] = [];
    const deletedProdWhere: string[][] = [];
    const auditLogs: Array<{ action: string; after?: unknown }> = [];

    const tx = {
      product: {
        findMany: vi.fn().mockImplementation(async (args?: { where?: { id?: { in?: string[] } } }) => {
          if (args?.where?.id?.in) {
            const set = new Set(args.where.id.in);
            return dbProducts.filter((p) => set.has(p.id) && !p.hasActivity);
          }
          return dbProducts;
        }),
        deleteMany: vi.fn().mockImplementation(async ({ where }: { where: { id: { in: string[] } } }) => {
          deletedProdWhere.push(where.id.in);
          return { count: where.id.in.length };
        }),
      },
      productUnit: {
        deleteMany: vi.fn().mockImplementation(async ({ where }: { where: { productId: { in: string[] } } }) => {
          deletedUnitWhere.push(where.productId.in);
          return { count: where.productId.in.length };
        }),
      },
      auditLog: {
        create: vi.fn().mockImplementation(async ({ data }: { data: { action: string; after?: unknown } }) => {
          auditLogs.push(data);
          return data;
        }),
      },
    };

    const mockPrisma = {
      $transaction: vi.fn(async (cb: (t: typeof tx) => Promise<unknown>) => cb(tx)),
    } as unknown as typeof db;

    // Even if someone passes BOTH copies, at least 1 original MUST be preserved!
    const res = await cleanupDuplicateProducts(["id-69", "id-1"], "owner-1", mockPrisma);
    expect(res.deletedCount).toBe(1);
    expect(res.skippedCount).toBe(1);
    expect(res.deletedSkus).toEqual(["P-0069"]);
    expect(deletedUnitWhere).toEqual([["id-69"]]);
    expect(deletedProdWhere).toEqual([["id-69"]]);
    expect(auditLogs).toHaveLength(1);
    expect(auditLogs[0]?.action).toBe("CLEANUP_DUPLICATE_PRODUCTS");
  });
});
