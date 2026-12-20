import type ExcelJS from "exceljs";
import { formatInTimeZone } from "date-fns-tz";

async function loadExcelJS() {
  const mod = await import("exceljs");
  return mod.default;
}
import type { Prisma, Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow, formatDateBn } from "@/lib/dates";
import { mul, round2, toDec } from "@/lib/money";
import { formatStock } from "@/lib/units-core";

export const PRODUCT_EXPORT_HEADERS = [
  "SKU (ঐচ্ছিক)",
  "পণ্যের নাম (ইংরেজি) *",
  "পণ্যের নাম (বাংলা)",
  "ক্যাটাগরি *",
  "ব্র্যান্ড",
  "বেস ইউনিট *",
  "ন্যূনতম স্টক",
  "বেস বিক্রয় মূল্য",
  "বেস ক্রয় মূল্য",
  "অতিরিক্ত ইউনিট ১",
  "ফ্যাক্টর ১",
  "বিক্রয় মূল্য ১",
  "ক্রয় মূল্য ১",
  "অতিরিক্ত ইউনিট ২",
  "ফ্যাক্টর ২",
  "বিক্রয় মূল্য ২",
  "ক্রয় মূল্য ২",
  "অতিরিক্ত ইউনিট ৩",
  "ফ্যাক্টর ৩",
  "বিক্রয় মূল্য ৩",
  "ক্রয় মূল্য ৩",
  "বর্তমান স্টক (বেস)",
  "স্টক (পঠনযোগ্য)",
  "গড় ক্রয়মূল্য (৳)",
  "স্টক মূল্য (৳)",
  "সক্রিয়",
] as const;

export const CUSTOMER_EXPORT_HEADERS = [
  "নাম *",
  "ফোন (01XXXXXXXXX)",
  "ঠিকানা",
  "বর্তমান বাকি (৳)",
  "সর্বশেষ বিক্রয়ের তারিখ",
] as const;

export const SUPPLIER_EXPORT_HEADERS = [
  "নাম *",
  "ফোন (01XXXXXXXXX)",
  "ঠিকানা",
  "বর্তমান দেনা (৳)",
  "সর্বশেষ ক্রয়ের তারিখ",
] as const;

export interface ExcelExportResult {
  buffer: Buffer;
  filename: string;
  rowCount: number;
}

export interface ProductExportFilters {
  search?: string;
  categoryId?: string;
  brandId?: string;
  status?: "all" | "active" | "inactive";
  lowStock?: boolean;
}

export interface PartyExportFilters {
  search?: string;
  dueOnly?: boolean;
  showInactive?: boolean;
}

function assertCanExport(role: Role): void {
  if (role !== "OWNER" && role !== "MANAGER") {
    throw new Error("ক্যাশিয়ার কোনো ডেটা এক্সপোর্ট করতে পারবেন না");
  }
}

function styleHeaderAndFreeze(
  ws: ExcelJS.Worksheet,
  widths: readonly number[],
  formats?: Record<number, string>,
): void {
  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFE8F0FE" },
    };
    cell.border = {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" },
    };
  });

  ws.views = [{ state: "frozen", ySplit: 1 }];

  widths.forEach((w, idx) => {
    const col = ws.getColumn(idx + 1);
    col.width = w;
    const fmt = formats?.[idx + 1];
    if (fmt) col.numFmt = fmt;
  });
}

function decToNumOrBlank(
  val: { toString(): string } | string | number | null | undefined,
  decimals = 2,
): number | "" {
  if (val === null || val === undefined || String(val).trim() === "") return "";
  return Number(toDec(val).toFixed(decimals));
}

function factorToNum(val: { toString(): string } | string | number): number {
  return Number(toDec(val).toString());
}

function todayYmdDhaka(): string {
  return formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");
}

export async function exportProductsExcel(
  params: {
    scope: "all" | "filtered";
    filters?: ProductExportFilters;
    actorRole: Role;
  },
  prismaClient: typeof db = db,
): Promise<ExcelExportResult> {
  assertCanExport(params.actorRole);

  const where: Prisma.ProductWhereInput = {};
  if (params.scope === "filtered" && params.filters) {
    const f = params.filters;
    if (f.search?.trim()) {
      const q = f.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { nameBn: { contains: q, mode: "insensitive" } },
        { sku: { contains: q, mode: "insensitive" } },
        { barcode: { contains: q, mode: "insensitive" } },
      ];
    }
    if (f.categoryId) where.categoryId = f.categoryId;
    if (f.brandId) where.brandId = f.brandId;
    if (f.status === "active") where.isActive = true;
    if (f.status === "inactive") where.isActive = false;
  }

  let products = await prismaClient.product.findMany({
    where,
    include: {
      category: { select: { name: true } },
      brand: { select: { name: true } },
      baseUnit: { select: { id: true, nameBn: true, dimension: true } },
      productUnits: {
        include: {
          unit: { select: { id: true, nameBn: true, dimension: true } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: [{ sku: "asc" }],
  });

  if (params.scope === "filtered" && params.filters?.lowStock) {
    products = products.filter((p) => toDec(p.stockQty).lte(toDec(p.minStock)));
  }

  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ফারদিন স্টোর";
  wb.created = dhakaNow();

  const ws = wb.addWorksheet("প্রোডাক্ট");
  ws.addRow([...PRODUCT_EXPORT_HEADERS]);

  const MONEY_FMT = "#,##0.00";
  const QTY_FMT = "#,##0.###";

  for (const p of products) {
    const basePu = p.productUnits.find((u) => u.unitId === p.baseUnitId);
    const extraUnits = p.productUnits
      .filter((u) => u.unitId !== p.baseUnitId)
      .slice(0, 3);

    const extraCells: Array<string | number> = [];
    for (let i = 0; i < 3; i++) {
      const ex = extraUnits[i];
      if (ex) {
        extraCells.push(
          ex.unit.nameBn,
          factorToNum(ex.factor),
          decToNumOrBlank(ex.salePrice, 2),
          decToNumOrBlank(ex.purchasePrice, 2),
        );
      } else {
        extraCells.push("", "", "", "");
      }
    }

    const stockQtyDec = toDec(p.stockQty);
    const avgCostDec = round2(p.avgCost);
    const stockValueDec = round2(mul(stockQtyDec, avgCostDec));
    const readableStock = formatStock(stockQtyDec, p.productUnits, p.baseUnit);

    ws.addRow([
      p.sku,
      p.name,
      p.nameBn ?? "",
      p.category.name,
      p.brand?.name ?? "",
      p.baseUnit.nameBn,
      Number(toDec(p.minStock).toString()),
      decToNumOrBlank(basePu?.salePrice, 2),
      decToNumOrBlank(basePu?.purchasePrice, 2),
      ...extraCells,
      Number(stockQtyDec.toFixed(3)),
      readableStock,
      Number(avgCostDec.toFixed(2)),
      Number(stockValueDec.toFixed(2)),
      p.isActive ? "হ্যাঁ" : "না",
    ]);
  }

  styleHeaderAndFreeze(
    ws,
    [
      14, 24, 24, 18, 16, 14, 14, 16, 16, 16, 12, 16, 16, 16, 12, 16, 16, 16,
      12, 16, 16, 18, 22, 16, 18, 10,
    ],
    {
      7: QTY_FMT,
      8: MONEY_FMT,
      9: MONEY_FMT,
      11: QTY_FMT,
      12: MONEY_FMT,
      13: MONEY_FMT,
      15: QTY_FMT,
      16: MONEY_FMT,
      17: MONEY_FMT,
      19: QTY_FMT,
      20: MONEY_FMT,
      21: MONEY_FMT,
      22: QTY_FMT,
      24: MONEY_FMT,
      25: MONEY_FMT,
    },
  );

  const arr = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arr),
    filename: `fardin-products-${todayYmdDhaka()}.xlsx`,
    rowCount: products.length,
  };
}

export async function exportCustomersExcel(
  params: {
    scope: "all" | "filtered";
    filters?: PartyExportFilters;
    actorRole: Role;
  },
  prismaClient: typeof db = db,
): Promise<ExcelExportResult> {
  assertCanExport(params.actorRole);

  const where: Prisma.CustomerWhereInput = { isWalkIn: false };
  if (params.scope === "filtered" && params.filters) {
    const f = params.filters;
    if (!f.showInactive) where.isActive = true;
    if (f.dueOnly) where.balance = { gt: 0 };
    if (f.search?.trim()) {
      const q = f.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  const [customers, lastSales] = await Promise.all([
    prismaClient.customer.findMany({
      where,
      orderBy: { name: "asc" },
    }),
    prismaClient.sale.groupBy({
      by: ["customerId"],
      where: { status: "POSTED" },
      _max: { date: true },
    }),
  ]);

  const lastSaleMap = new Map(
    lastSales.map((s) => [s.customerId, s._max.date]),
  );

  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ফারদিন স্টোর";
  wb.created = dhakaNow();

  const ws = wb.addWorksheet("কাস্টমার");
  ws.addRow([...CUSTOMER_EXPORT_HEADERS]);

  for (const c of customers) {
    const lastDate = lastSaleMap.get(c.id);
    ws.addRow([
      c.name,
      c.phone ?? "",
      c.address ?? "",
      Number(round2(c.balance).toFixed(2)),
      lastDate ? formatDateBn(lastDate) : "",
    ]);
  }

  styleHeaderAndFreeze(ws, [26, 18, 28, 18, 22], { 4: "#,##0.00" });

  const arr = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arr),
    filename: `fardin-customers-${todayYmdDhaka()}.xlsx`,
    rowCount: customers.length,
  };
}

export async function exportSuppliersExcel(
  params: {
    scope: "all" | "filtered";
    filters?: PartyExportFilters;
    actorRole: Role;
  },
  prismaClient: typeof db = db,
): Promise<ExcelExportResult> {
  assertCanExport(params.actorRole);

  const where: Prisma.SupplierWhereInput = {};
  if (params.scope === "filtered" && params.filters) {
    const f = params.filters;
    if (!f.showInactive) where.isActive = true;
    if (f.dueOnly) where.balance = { gt: 0 };
    if (f.search?.trim()) {
      const q = f.search.trim();
      where.OR = [
        { name: { contains: q, mode: "insensitive" } },
        { phone: { contains: q, mode: "insensitive" } },
      ];
    }
  }

  const [suppliers, lastPurchases] = await Promise.all([
    prismaClient.supplier.findMany({
      where,
      orderBy: { name: "asc" },
    }),
    prismaClient.purchase.groupBy({
      by: ["supplierId"],
      where: { status: "POSTED" },
      _max: { date: true },
    }),
  ]);

  const lastPurchaseMap = new Map(
    lastPurchases.map((p) => [p.supplierId, p._max.date]),
  );

  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ফারদিন স্টোর";
  wb.created = dhakaNow();

  const ws = wb.addWorksheet("সাপ্লায়ার");
  ws.addRow([...SUPPLIER_EXPORT_HEADERS]);

  for (const s of suppliers) {
    const lastDate = lastPurchaseMap.get(s.id);
    ws.addRow([
      s.name,
      s.phone ?? "",
      s.address ?? "",
      Number(round2(s.balance).toFixed(2)),
      lastDate ? formatDateBn(lastDate) : "",
    ]);
  }

  styleHeaderAndFreeze(ws, [26, 18, 28, 18, 22], { 4: "#,##0.00" });

  const arr = await wb.xlsx.writeBuffer();
  return {
    buffer: Buffer.from(arr),
    filename: `fardin-suppliers-${todayYmdDhaka()}.xlsx`,
    rowCount: suppliers.length,
  };
}
