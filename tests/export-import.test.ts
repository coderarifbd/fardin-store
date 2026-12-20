import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import Decimal from "decimal.js";
import {
  exportCustomersExcel,
  exportProductsExcel,
  exportSuppliersExcel,
} from "@/lib/services/export";
import { commitImport, parseAndValidateImport } from "@/lib/services/import";
import { formatShortAxis } from "@/components/reports/report-charts";
import { formatShortDateBn } from "@/lib/dates";
import type { db } from "@/lib/db";

const UNITS = [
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
    id: "u-meter",
    name: "meter",
    nameBn: "মিটার",
    symbol: "m",
    dimension: "LENGTH" as const,
    toStandard: new Decimal("1"),
    isStandard: true,
    allowFraction: true,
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
    id: "u-piece",
    name: "piece",
    nameBn: "পিস",
    symbol: "pc",
    dimension: "COUNT" as const,
    toStandard: new Decimal("1"),
    isStandard: true,
    allowFraction: false,
  },
];

function createRoundTripMockDb() {
  const categories = [
    { id: "cat-1", name: "তার" },
    { id: "cat-2", name: "লাইট" },
  ];
  const brands = [{ id: "br-1", name: "BRB" }];

  const products = [
    {
      id: "p-1",
      sku: "WIRE-15",
      name: "1.5 RM Wire",
      nameBn: "১.৫ আরএম তার",
      categoryId: "cat-1",
      brandId: "br-1",
      baseUnitId: "u-yard",
      minStock: new Decimal("50"),
      stockQty: new Decimal("385"),
      avgCost: new Decimal("18.50"),
      isActive: true,
    },
    {
      id: "p-2",
      sku: "BULB-12",
      name: "LED Bulb 12W",
      nameBn: "এলইডি বাল্ব ১২W",
      categoryId: "cat-2",
      brandId: null as string | null,
      baseUnitId: "u-piece",
      minStock: new Decimal("10"),
      stockQty: new Decimal("40"),
      avgCost: new Decimal("110.00"),
      isActive: true,
    },
  ];

  const productUnits = [
    {
      productId: "p-1",
      unitId: "u-yard",
      factor: new Decimal("1"),
      salePrice: new Decimal("22.00"),
      purchasePrice: new Decimal("18.00"),
      isDefaultSale: true,
      isDefaultPurchase: false,
    },
    {
      productId: "p-1",
      unitId: "u-coil",
      factor: new Decimal("100"),
      salePrice: new Decimal("2050.00"),
      purchasePrice: new Decimal("1800.00"),
      isDefaultSale: false,
      isDefaultPurchase: true,
    },
    {
      productId: "p-1",
      unitId: "u-foot",
      factor: new Decimal("0.333333"),
      salePrice: null as Decimal | null,
      purchasePrice: null as Decimal | null,
      isDefaultSale: false,
      isDefaultPurchase: false,
    },
    {
      productId: "p-1",
      unitId: "u-meter",
      factor: new Decimal("1.093613"),
      salePrice: null as Decimal | null,
      purchasePrice: null as Decimal | null,
      isDefaultSale: false,
      isDefaultPurchase: false,
    },
    {
      productId: "p-2",
      unitId: "u-piece",
      factor: new Decimal("1"),
      salePrice: new Decimal("160.00"),
      purchasePrice: new Decimal("110.00"),
      isDefaultSale: true,
      isDefaultPurchase: true,
    },
  ];

  const customers = [
    {
      id: "c-1",
      name: "করিম ইলেকট্রিশিয়ান",
      phone: "01711000011",
      address: "মিরপুর, ঢাকা",
      openingBalance: new Decimal("500.00"),
      balance: new Decimal("500.00"),
      isWalkIn: false,
      isActive: true,
    },
  ];

  const suppliers = [
    {
      id: "s-1",
      name: "নবাবপুর কেবল হাউজ",
      phone: "01712000033",
      address: "নবাবপুর, ঢাকা",
      openingBalance: new Decimal("2000.00"),
      balance: new Decimal("2000.00"),
      isActive: true,
    },
  ];

  let productUpdateCalls = 0;
  let unitUpsertCalls = 0;
  const auditLogs: Array<{ action: string; after?: unknown }> = [];

  const hydrateProduct = (p: (typeof products)[number]) => ({
    ...p,
    category: categories.find((c) => c.id === p.categoryId)!,
    brand: p.brandId ? (brands.find((b) => b.id === p.brandId) ?? null) : null,
    baseUnit: UNITS.find((u) => u.id === p.baseUnitId)!,
    productUnits: productUnits
      .filter((pu) => pu.productId === p.id)
      .map((pu) => ({
        ...pu,
        unit: UNITS.find((u) => u.id === pu.unitId)!,
      })),
  });

  const tx = {
    unit: { findMany: async () => UNITS },
    category: {
      findMany: async () => categories,
      create: async ({ data }: { data: { name: string } }) => {
        const c = { id: `cat-${categories.length + 1}`, name: data.name };
        categories.push(c);
        return c;
      },
    },
    brand: {
      findMany: async () => brands,
      create: async ({ data }: { data: { name: string } }) => {
        const b = { id: `br-${brands.length + 1}`, name: data.name };
        brands.push(b);
        return b;
      },
    },
    product: {
      findMany: async () => products.map(hydrateProduct),
      findUnique: async ({ where }: { where: { sku: string } }) => {
        const p = products.find((x) => x.sku === where.sku);
        return p ? hydrateProduct(p) : null;
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Record<string, unknown>;
      }) => {
        productUpdateCalls += 1;
        const p = products.find((x) => x.id === where.id)!;
        if (data.name !== undefined) p.name = String(data.name);
        if (data.nameBn !== undefined) p.nameBn = data.nameBn as string;
        if (data.minStock !== undefined) p.minStock = new Decimal(String(data.minStock));
        if (data.isActive !== undefined) p.isActive = Boolean(data.isActive);
        return p;
      },
    },
    productUnit: {
      upsert: async ({
        where,
        update,
      }: {
        where: { productId_unitId: { productId: string; unitId: string } };
        update: {
          factor: string;
          salePrice: string | null;
          purchasePrice: string | null;
        };
      }) => {
        unitUpsertCalls += 1;
        const existing = productUnits.find(
          (pu) =>
            pu.productId === where.productId_unitId.productId &&
            pu.unitId === where.productId_unitId.unitId,
        );
        if (existing) {
          existing.factor = new Decimal(update.factor);
          existing.salePrice = update.salePrice
            ? new Decimal(update.salePrice)
            : null;
          existing.purchasePrice = update.purchasePrice
            ? new Decimal(update.purchasePrice)
            : null;
        }
        return existing;
      },
    },
    customer: {
      findMany: async () => customers,
      findUnique: async ({ where }: { where: { phone: string } }) =>
        customers.find((c) => c.phone === where.phone) ?? null,
      findFirst: async () => null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { name: string; address: string | null };
      }) => {
        const c = customers.find((x) => x.id === where.id)!;
        c.name = data.name;
        c.address = data.address ?? "";
        return c;
      },
    },
    supplier: {
      findMany: async () => suppliers,
      findFirst: async ({ where }: { where: { phone?: string } }) =>
        where.phone
          ? (suppliers.find((s) => s.phone === where.phone) ?? null)
          : null,
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: { name: string; address: string | null };
      }) => {
        const s = suppliers.find((x) => x.id === where.id)!;
        s.name = data.name;
        s.address = data.address ?? "";
        return s;
      },
    },
    sale: {
      groupBy: async () => [
        { customerId: "c-1", _max: { date: new Date("2026-12-19T06:00:00Z") } },
      ],
    },
    purchase: {
      groupBy: async () => [
        { supplierId: "s-1", _max: { date: new Date("2026-12-18T06:00:00Z") } },
      ],
    },
    auditLog: {
      create: async ({ data }: { data: { action: string; after?: unknown } }) => {
        auditLogs.push(data);
        return data;
      },
    },
  };

  const client = {
    ...tx,
    $transaction: async <T>(fn: (c: typeof tx) => Promise<T>) => fn(tx),
  };

  return {
    client: client as unknown as typeof db,
    getCounts: () => ({ productUpdateCalls, unitUpsertCalls, auditLogs }),
    products,
    productUnits,
    customers,
    suppliers,
  };
}

describe("Excel Export & Re-Import Round-Trip", () => {
  it("exports products with real numbers, frozen header, readable stock, and re-importing produces 0 errors and 0 changes", async () => {
    const mock = createRoundTripMockDb();

    const exp = await exportProductsExcel(
      { scope: "all", actorRole: "OWNER" },
      mock.client,
    );
    expect(exp.filename).toMatch(/^fardin-products-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(exp.rowCount).toBe(2);

    // Inspect workbook formatting
    const wb = new ExcelJS.Workbook();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await wb.xlsx.load(exp.buffer as any);
    const ws = wb.worksheets[0]!;
    expect(ws.views[0]?.state).toBe("frozen");
    expect(ws.getRow(1).font?.bold).toBe(true);
    // Row 2 is WIRE-15 (385 yd = 3 coils + 85 yd)
    expect(ws.getRow(2).getCell(1).value).toBe("WIRE-15");
    expect(typeof ws.getRow(2).getCell(8).value).toBe("number"); // base sale price
    expect(ws.getRow(2).getCell(22).value).toBe(385); // current stock (number)
    expect(ws.getRow(2).getCell(23).value).toBe("৩ কয়েল + ৮৫ গজ"); // readable stock
    expect(ws.getRow(2).getCell(24).value).toBe(18.5); // avgCost
    expect(ws.getRow(2).getCell(25).value).toBe(7122.5); // stockValue

    // Round-trip re-import of the exact exported file => 0 errors, 0 changes!
    const preview = await parseAndValidateImport(
      "products",
      exp.buffer,
      mock.client,
    );
    expect(preview.totalRows).toBe(2);
    expect(preview.errorRows).toBe(0);

    const commit = await commitImport(
      "products",
      exp.buffer,
      "owner-1",
      mock.client,
    );
    expect(commit.createdCount).toBe(0);
    expect(commit.updatedCount).toBe(0);
    expect(commit.unchangedCount).toBe(2);
    expect(mock.getCounts().productUpdateCalls).toBe(0);
    expect(mock.getCounts().unitUpsertCalls).toBe(0);

    // Edit price & stock cell in exported sheet, then re-import => updates price, NEVER changes stock!
    ws.getRow(2).getCell(8).value = 25; // change base sale price 22 -> 25
    ws.getRow(2).getCell(22).value = 9999; // attempt to edit stock column
    const editedBuf = Buffer.from(await wb.xlsx.writeBuffer());

    const commitEdited = await commitImport(
      "products",
      editedBuf,
      "owner-1",
      mock.client,
    );
    expect(commitEdited.createdCount).toBe(0);
    expect(commitEdited.updatedCount).toBe(1);
    expect(commitEdited.unchangedCount).toBe(1);
    expect(mock.products[0]!.stockQty.toString()).toBe("385"); // stock untouched!
    expect(mock.productUnits[0]!.salePrice?.toFixed(2)).toBe("25.00");
  });

  it("exports customers and suppliers and re-imports with 0 changes and 0 errors", async () => {
    const mock = createRoundTripMockDb();

    const custExp = await exportCustomersExcel(
      { scope: "all", actorRole: "MANAGER" },
      mock.client,
    );
    expect(custExp.filename).toMatch(
      /^fardin-customers-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    const custCommit = await commitImport(
      "customers",
      custExp.buffer,
      "owner-1",
      mock.client,
    );
    expect(custCommit.createdCount).toBe(0);
    expect(custCommit.updatedCount).toBe(0);
    expect(custCommit.unchangedCount).toBe(1);
    expect(mock.customers[0]!.balance.toFixed(2)).toBe("500.00");

    const supExp = await exportSuppliersExcel(
      { scope: "all", actorRole: "OWNER" },
      mock.client,
    );
    expect(supExp.filename).toMatch(
      /^fardin-suppliers-\d{4}-\d{2}-\d{2}\.xlsx$/,
    );
    const supCommit = await commitImport(
      "suppliers",
      supExp.buffer,
      "owner-1",
      mock.client,
    );
    expect(supCommit.createdCount).toBe(0);
    expect(supCommit.updatedCount).toBe(0);
    expect(supCommit.unchangedCount).toBe(1);
    expect(mock.suppliers[0]!.balance.toFixed(2)).toBe("2000.00");
  });

  it("blocks CASHIER from exporting products, customers, or suppliers", async () => {
    const mock = createRoundTripMockDb();
    await expect(
      exportProductsExcel({ scope: "all", actorRole: "CASHIER" }, mock.client),
    ).rejects.toThrow("ক্যাশিয়ার");
    await expect(
      exportCustomersExcel({ scope: "all", actorRole: "CASHIER" }, mock.client),
    ).rejects.toThrow("ক্যাশিয়ার");
    await expect(
      exportSuppliersExcel({ scope: "all", actorRole: "CASHIER" }, mock.client),
    ).rejects.toThrow("ক্যাশিয়ার");
  });
});

describe("Typography & Chart Axis Formatting", () => {
  it("formats Y-axis with space before হাজার/লাখ and X-axis dates as ১৯ ডিসে", () => {
    expect(formatShortAxis(2000)).toBe("২ হাজার");
    expect(formatShortAxis(150000)).toBe("১.৫ লাখ");
    expect(formatShortAxis(-2500)).toBe("-২.৫ হাজার");
    expect(formatShortDateBn("2026-12-19")).toBe("১৯ ডিসে");
    expect(formatShortDateBn("2026-01-05")).toBe("৫ জানু");
  });
});
