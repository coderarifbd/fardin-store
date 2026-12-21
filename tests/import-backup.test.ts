import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import Decimal from "decimal.js";
import {
  commitImport,
  parseAndValidateImport,
  PRODUCT_HEADERS,
} from "@/lib/services/import";
import {
  BACKUP_TABLE_NAMES,
  createBackupZipBuffer,
  type BackupManifest,
} from "@/lib/services/backup";
import { computeSaleLines } from "@/lib/services/sale";
import { fiscalYearRange } from "@/lib/dates";
import type { db } from "@/lib/db";

const SEEDED_UNITS = [
  {
    id: "u-yard",
    name: "yard",
    nameBn: "গজ",
    symbol: "yd",
    dimension: "LENGTH" as const,
    toStandard: new Decimal("0.9144"),
    isStandard: true,
    allowFraction: true,
  },
  {
    id: "u-foot",
    name: "foot",
    nameBn: "ফুট",
    symbol: "ft",
    dimension: "LENGTH" as const,
    toStandard: new Decimal("0.3048"),
    isStandard: true,
    allowFraction: true,
  },
  {
    id: "u-piece",
    name: "piece",
    nameBn: "পিস",
    symbol: "pc",
    dimension: "COUNT" as const,
    toStandard: new Decimal("1"),
    isStandard: true,
    allowFraction: false,
  },
  {
    id: "u-coil",
    name: "coil",
    nameBn: "কয়েল",
    symbol: "coil",
    dimension: "PACK" as const,
    toStandard: new Decimal("1"),
    isStandard: false,
    allowFraction: false,
  },
  {
    id: "u-box",
    name: "box",
    nameBn: "বক্স",
    symbol: "box",
    dimension: "PACK" as const,
    toStandard: new Decimal("1"),
    isStandard: false,
    allowFraction: false,
  },
];

async function makeProductWorkbookBuffer(
  rows: Array<Array<string | number>>,
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("প্রোডাক্ট");
  ws.addRow([...PRODUCT_HEADERS]);
  for (const r of rows) {
    ws.addRow(r);
  }
  const buf = await wb.xlsx.writeBuffer();
  return Buffer.from(buf);
}

function createMockImportDb() {
  let idSeq = 1;
  const nextId = (prefix: string) => `${prefix}-${idSeq++}`;

  const categories: Array<{ id: string; name: string }> = [];
  const brands: Array<{ id: string; name: string }> = [];
  const products: Array<{
    id: string;
    sku: string;
    name: string;
    nameBn: string | null;
    categoryId: string;
    brandId: string | null;
    baseUnitId: string;
    minStock: string;
    stockQty: string;
    avgCost: string;
    isActive: boolean;
  }> = [];
  const productUnits: Array<{
    productId: string;
    unitId: string;
    factor: string;
    salePrice: string | null;
    purchasePrice: string | null;
    isDefaultSale: boolean;
    isDefaultPurchase: boolean;
  }> = [];
  const stockMovements: Array<{
    id: string;
    productId: string;
    type: string;
    qtyBase: string;
    costPerBase: string;
    balanceAfter: string;
  }> = [];
  const auditLogs: Array<{ action: string; entity: string; after?: unknown }> =
    [];
  const counters = new Map<string, number>();
  let counterWriteCalls = 0;
  let lastTxOptions: { maxWait?: number; timeout?: number } | undefined;

  const tx = {
    counter: {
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
        counterWriteCalls += 1;
        const next = (counters.get(where.key) ?? 0) + data.value.increment;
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
        counterWriteCalls += 1;
        if (counters.has(where.key)) {
          const next = counters.get(where.key)! + update.value.increment;
          counters.set(where.key, next);
          return { value: next };
        }
        counters.set(where.key, create.value);
        return { value: create.value };
      },
    },
    unit: {
      findMany: async () => SEEDED_UNITS,
    },
    category: {
      findMany: async () => categories,
      create: async ({ data }: { data: { name: string } }) => {
        const c = { id: nextId("cat"), name: data.name };
        categories.push(c);
        return c;
      },
    },
    brand: {
      findMany: async () => brands,
      create: async ({ data }: { data: { name: string } }) => {
        const b = { id: nextId("brand"), name: data.name };
        brands.push(b);
        return b;
      },
    },
    product: {
      findMany: async (args?: {
        where?: { sku?: { in?: string[] } };
        include?: { productUnits?: boolean };
      }) => {
        const skuSet = args?.where?.sku?.in
          ? new Set(args.where.sku.in)
          : null;
        const list = skuSet
          ? products.filter((p) => skuSet.has(p.sku))
          : products;
        if (args?.include?.productUnits) {
          return list.map((p) => ({
            ...p,
            productUnits: productUnits.filter((pu) => pu.productId === p.id),
          }));
        }
        return list;
      },
      findUnique: async ({ where }: { where: { sku: string } }) => {
        const p = products.find((x) => x.sku === where.sku);
        if (!p) return null;
        return {
          ...p,
          productUnits: productUnits.filter((pu) => pu.productId === p.id),
        };
      },
      create: async ({
        data,
      }: {
        data: {
          sku: string;
          name: string;
          nameBn: string | null;
          categoryId: string;
          brandId: string | null;
          baseUnitId: string;
          minStock: string;
          stockQty: string;
          avgCost: string;
          isActive: boolean;
          productUnits?: {
            create: Array<{
              unitId: string;
              factor: string;
              salePrice: string | null;
              purchasePrice: string | null;
              isDefaultSale: boolean;
              isDefaultPurchase: boolean;
            }>;
          };
        };
      }) => {
        const p = {
          id: nextId("prod"),
          sku: data.sku,
          name: data.name,
          nameBn: data.nameBn,
          categoryId: data.categoryId,
          brandId: data.brandId,
          baseUnitId: data.baseUnitId,
          minStock: data.minStock,
          stockQty: data.stockQty,
          avgCost: data.avgCost,
          isActive: data.isActive,
        };
        products.push(p);
        for (const pu of data.productUnits?.create ?? []) {
          productUnits.push({ productId: p.id, ...pu });
        }
        return p;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<(typeof products)[number]>;
      }) => {
        const p = products.find((x) => x.id === where.id)!;
        Object.assign(p, data);
        return p;
      },
    },
    productUnit: {
      upsert: async ({
        where,
        update,
        create,
      }: {
        where: { productId_unitId: { productId: string; unitId: string } };
        update: {
          factor: string;
          salePrice: string | null;
          purchasePrice: string | null;
        };
        create: {
          productId: string;
          unitId: string;
          factor: string;
          salePrice: string | null;
          purchasePrice: string | null;
          isDefaultSale: boolean;
          isDefaultPurchase: boolean;
        };
      }) => {
        const existing = productUnits.find(
          (pu) =>
            pu.productId === where.productId_unitId.productId &&
            pu.unitId === where.productId_unitId.unitId,
        );
        if (existing) {
          Object.assign(existing, update);
          return existing;
        }
        productUnits.push(create);
        return create;
      },
    },
    stockMovement: {
      create: async ({
        data,
      }: {
        data: {
          productId: string;
          type: string;
          qtyBase: string;
          costPerBase: string;
          balanceAfter: string;
        };
      }) => {
        const m = { id: nextId("sm"), ...data };
        stockMovements.push(m);
        return m;
      },
    },
    auditLog: {
      create: async ({
        data,
      }: {
        data: { action: string; entity: string; after?: unknown };
      }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const client = {
    ...tx,
    $transaction: async <T>(
      fn: (c: typeof tx) => Promise<T>,
      opts?: { maxWait?: number; timeout?: number },
    ) => {
      lastTxOptions = opts;
      return fn(tx);
    },
  };

  return {
    client: client as unknown as typeof db,
    getCounterWriteCalls: () => counterWriteCalls,
    getLastTxOptions: () => lastTxOptions,
    state: {
      categories,
      brands,
      products,
      productUnits,
      stockMovements,
      auditLogs,
    },
  };
}

describe("Phase 13 — Bulk Import", () => {
  it("imports a 3-row product sheet with blank SKUs (auto-numbered P-0001..P-0003), creates exact stockQty & avgCost, and avoids duplicating opening stock on re-upload", async () => {
    const mock = createMockImportDb();

    const buf = await makeProductWorkbookBuffer([
      // Wire with coil (factor 100) + foot (auto standardFactor), opening 3 coils @ 1800 => 300 yd, avgCost 18.00
      [
        "",
        "1.5 RM Wire",
        "১.৫ আরএম তার",
        "তার",
        "BRB",
        "গজ",
        20,
        22,
        18,
        "কয়েল",
        100,
        2050,
        1800,
        "ফুট",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        3,
        "কয়েল",
        1800,
      ],
      // Switch with box (factor 20), opening 2 boxes @ 640 => 40 pc, avgCost 32.00
      [
        "",
        "One-Way Switch",
        "ওয়ান-ওয়ে সুইচ",
        "সুইচ",
        "Superstar",
        "পিস",
        10,
        45,
        32,
        "বক্স",
        20,
        850,
        640,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        2,
        "বক্স",
        640,
      ],
      // LED bulb 50 pc @ 120 => 50 pc, avgCost 120.00
      [
        "",
        "LED Bulb 12W",
        "এলইডি বাল্ব ১২W",
        "লাইট",
        "Walton",
        "পিস",
        15,
        160,
        120,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        50,
        "পিস",
        120,
      ],
    ]);

    const preview = await parseAndValidateImport("products", buf, mock.client);
    expect(preview.totalRows).toBe(3);
    expect(preview.errorRows).toBe(0);
    expect(preview.validRows).toBe(3);
    expect(preview.productRows?.[0]?.sku).toBe("স্বয়ংক্রিয়");

    const res1 = await commitImport("products", buf, "owner-1", mock.client);
    expect(res1.createdCount).toBe(3);
    expect(res1.updatedCount).toBe(0);
    expect(res1.openingStockCount).toBe(3);

    // Verify auto-numbered sequential SKUs P-0001, P-0002, P-0003
    expect(mock.state.products.map((p) => p.sku)).toEqual([
      "P-0001",
      "P-0002",
      "P-0003",
    ]);

    // Verify wire stock & avgCost
    const wire = mock.state.products.find((p) => p.sku === "P-0001")!;
    expect(wire.stockQty).toBe("300.000");
    expect(wire.avgCost).toBe("18.00");

    // Verify coil unit + auto foot unit attached to wire
    const wireUnits = mock.state.productUnits.filter(
      (u) => u.productId === wire.id,
    );
    expect(wireUnits).toHaveLength(3);
    expect(wireUnits.find((u) => u.unitId === "u-coil")?.factor).toBe("100");
    expect(
      Number(wireUnits.find((u) => u.unitId === "u-foot")?.factor),
    ).toBeCloseTo(1 / 3, 4);

    // Verify switch & LED
    const sw = mock.state.products.find((p) => p.sku === "P-0002")!;
    expect(sw.stockQty).toBe("40.000");
    expect(sw.avgCost).toBe("32.00");

    const led = mock.state.products.find((p) => p.sku === "P-0003")!;
    expect(led.stockQty).toBe("50.000");
    expect(led.avgCost).toBe("120.00");

    // Verify 3 OPENING stock movements created
    expect(mock.state.stockMovements).toHaveLength(3);
    expect(mock.state.auditLogs).toHaveLength(1);

    // Re-uploading the existing SKUs produces 0 changes and NEVER duplicates opening stock!
    const existingBuf = await makeProductWorkbookBuffer([
      [
        "P-0001",
        "1.5 RM Wire",
        "১.৫ আরএম তার",
        "তার",
        "BRB",
        "গজ",
        20,
        22,
        18,
        "কয়েল",
        100,
        2050,
        1800,
        "ফুট",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        3,
        "কয়েল",
        1800,
      ],
      [
        "P-0002",
        "One-Way Switch",
        "ওয়ান-ওয়ে সুইচ",
        "সুইচ",
        "Superstar",
        "পিস",
        10,
        45,
        32,
        "বক্স",
        20,
        850,
        640,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        2,
        "বক্স",
        640,
      ],
      [
        "P-0003",
        "LED Bulb 12W",
        "এলইডি বাল্ব ১২W",
        "লাইট",
        "Walton",
        "পিস",
        15,
        160,
        120,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        50,
        "পিস",
        120,
      ],
    ]);

    const res2 = await commitImport("products", existingBuf, "owner-1", mock.client);
    expect(res2.createdCount).toBe(0);
    expect(res2.updatedCount).toBe(0);
    expect(res2.unchangedCount).toBe(3);
    expect(res2.openingStockCount).toBe(0);
    expect(mock.state.stockMovements).toHaveLength(3);
    expect(wire.stockQty).toBe("300.000");
  });

  it("reserves SKUs in one counter write and sets extended transaction timeout for large imports", async () => {
    const mock = createMockImportDb();
    const rows = Array.from({ length: 50 }, (_, idx) => [
      "",
      `Bulk Item ${idx + 1}`,
      `বাল্ক পণ্য ${idx + 1}`,
      "লাইট",
      "LOCAL",
      "পিস",
      5,
      100,
      70,
    ]);
    const buf = await makeProductWorkbookBuffer(rows);

    const res = await commitImport("products", buf, "owner-1", mock.client);
    expect(res.createdCount).toBe(50);
    expect(mock.getCounterWriteCalls()).toBe(1);
    expect(mock.getLastTxOptions()?.timeout).toBeGreaterThanOrEqual(60_000);
    expect(mock.state.products).toHaveLength(50);
    expect(mock.state.products[0]?.sku).toBe("P-0001");
    expect(mock.state.products[49]?.sku).toBe("P-0050");
  });

  it("blocks import when a non-blank SKU does not exist in DB, or unit/qty is invalid", async () => {
    const mock = createMockImportDb();

    const invalidBuf = await makeProductWorkbookBuffer([
      // Non-existent SKU + fractional opening qty on piece (allowFraction = false)
      [
        "P-9999",
        "Socket",
        "সকেট",
        "সুইচ",
        "",
        "পিস",
        5,
        80,
        60,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        2.5,
        "পিস",
        60,
      ],
      // Blank SKU + unknown base unit
      [
        "",
        "Unknown Unit Item",
        "",
        "অন্যান্য",
        "",
        "অজানা-ইউনিট",
        0,
        10,
        5,
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
        "",
      ],
    ]);

    const preview = await parseAndValidateImport(
      "products",
      invalidBuf,
      mock.client,
    );
    expect(preview.totalRows).toBe(2);
    expect(preview.errorRows).toBe(2);
    expect(preview.productRows?.[0].errors).toContain(
      "এই SKU পাওয়া যায়নি, নতুন পণ্যের জন্য ঘর খালি রাখুন",
    );
    expect(preview.productRows?.[1].errors.length).toBeGreaterThan(0);

    await expect(
      commitImport("products", invalidBuf, "owner-1", mock.client),
    ).rejects.toThrow("ত্রুটি");
    expect(mock.state.products).toHaveLength(0);
  });
});

describe("Phase 13 — Backup ZIP", () => {
  it("exports every table and NEVER includes passwordHash", async () => {
    const sampleUserWithSecret = {
      id: "u1",
      name: "মালিক",
      phone: "01711111111",
      email: "owner@fardin.store",
      passwordHash: "$2b$10$SUPER_SECRET_HASH_MUST_NEVER_APPEAR",
      role: "OWNER",
      isActive: true,
      createdAt: new Date("2026-01-01T00:00:00Z"),
      updatedAt: new Date("2026-01-01T00:00:00Z"),
    };

    const emptyFindMany = async () => [];
    const mockBackupDb = {
      user: {
        findMany: async ({ select }: { select?: Record<string, boolean> }) => {
          // Simulate Prisma `select`: only return requested keys
          if (!select) return [sampleUserWithSecret];
          const out: Record<string, unknown> = {};
          for (const [k, v] of Object.entries(select)) {
            if (v && k in sampleUserWithSecret) {
              out[k] =
                sampleUserWithSecret[k as keyof typeof sampleUserWithSecret];
            }
          }
          return [out];
        },
      },
      setting: { findMany: async () => [{ id: "s1", shopName: "ফারদিন স্টোর" }] },
      counter: { findMany: async () => [{ key: "product_sku", value: 4 }] },
      unit: { findMany: async () => SEEDED_UNITS },
      category: { findMany: emptyFindMany },
      brand: { findMany: emptyFindMany },
      product: { findMany: emptyFindMany },
      productUnit: { findMany: emptyFindMany },
      supplier: { findMany: emptyFindMany },
      customer: { findMany: emptyFindMany },
      account: { findMany: emptyFindMany },
      expenseCategory: { findMany: emptyFindMany },
      recurringExpense: { findMany: emptyFindMany },
      purchase: { findMany: emptyFindMany },
      purchaseItem: { findMany: emptyFindMany },
      sale: { findMany: emptyFindMany },
      saleItem: { findMany: emptyFindMany },
      saleReturn: { findMany: emptyFindMany },
      saleReturnItem: { findMany: emptyFindMany },
      purchaseReturn: { findMany: emptyFindMany },
      purchaseReturnItem: { findMany: emptyFindMany },
      stockMovement: { findMany: emptyFindMany },
      transaction: { findMany: emptyFindMany },
      paymentAllocation: { findMany: emptyFindMany },
      expense: { findMany: emptyFindMany },
      employee: { findMany: emptyFindMany },
      attendance: { findMany: emptyFindMany },
      salaryPayment: { findMany: emptyFindMany },
      employeeAdvance: { findMany: emptyFindMany },
      salaryAdvanceAdjustment: { findMany: emptyFindMany },
      auditLog: { findMany: emptyFindMany },
    } as unknown as typeof db;

    const archive = await createBackupZipBuffer(mockBackupDb);
    expect(archive.filename).toMatch(/^fardin-store-backup-\d{8}-\d{6}\.zip$/);

    const zip = await JSZip.loadAsync(archive.buffer);
    const manifestText = await zip.file("manifest.json")!.async("string");
    const manifest = JSON.parse(manifestText) as BackupManifest;
    expect(manifest.app).toBe("fardin-store");
    expect(manifest.includesPasswordHash).toBe(false);
    expect(manifest.rowCounts.users).toBe(1);
    expect(manifest.rowCounts.units).toBe(SEEDED_UNITS.length);

    // Every single table must be present and contain NO passwordHash
    for (const tableName of BACKUP_TABLE_NAMES) {
      const f = zip.file(`data/${tableName}.json`);
      expect(f, `Missing table file data/${tableName}.json`).not.toBeNull();
      const content = await f!.async("string");
      expect(content).not.toContain("passwordHash");
      expect(content).not.toContain("SUPER_SECRET_HASH");
    }
  });
});

describe("Phase 13 — Settings Rules (Fiscal Year & Cashier Max Discount)", () => {
  it("computes fiscal year ranges properly for custom start months", () => {
    const jan = fiscalYearRange(2026, 1);
    expect(jan.start.toISOString()).toBe("2025-12-31T18:00:00.000Z"); // 2026-01-01 00:00 +06:00
    expect(jan.end.toISOString()).toBe("2026-12-31T17:59:59.999Z"); // 2026-12-31 23:59:59.999 +06:00

    const jul = fiscalYearRange(2026, 7);
    expect(jul.start.toISOString()).toBe("2026-06-30T18:00:00.000Z"); // 2026-07-01 00:00 +06:00
    expect(jul.end.toISOString()).toBe("2027-06-30T17:59:59.999Z"); // 2027-06-30 23:59:59.999 +06:00
  });

  it("blocks CASHIER discount above configured cashierMaxDiscountPct but allows OWNER", () => {
    const baseItem = {
      productId: "p1",
      unitId: "u-piece",
      qty: "10",
      factor: "1",
      unitPrice: "100",
      lineDiscount: "0",
      avgCost: "70",
      unit: { nameBn: "পিস", allowFraction: false },
      setSalePrice: new Decimal("100"),
    };

    // 10% discount when cashier limit is 5% -> rejected for CASHIER
    expect(() =>
      computeSaleLines({
        items: [baseItem],
        invoiceDiscount: "100",
        actorRole: "CASHIER",
        cashierMaxDiscountPct: "5",
      }),
    ).toThrow("সর্বোচ্চ");

    // 5% discount when limit is 5% -> allowed for CASHIER
    const ok = computeSaleLines({
      items: [baseItem],
      invoiceDiscount: "50",
      actorRole: "CASHIER",
      cashierMaxDiscountPct: "5",
    });
    expect(ok.total.toFixed(2)).toBe("950.00");

    // 10% discount allowed for OWNER
    const ownerOk = computeSaleLines({
      items: [baseItem],
      invoiceDiscount: "100",
      actorRole: "OWNER",
      cashierMaxDiscountPct: "5",
    });
    expect(ownerOk.total.toFixed(2)).toBe("900.00");
  });
});
