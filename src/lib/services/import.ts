import type ExcelJS from "exceljs";
import Decimal from "decimal.js";

async function loadExcelJS() {
  const mod = await import("exceljs");
  return mod.default;
}
import type { UnitDimension } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dhakaNow } from "@/lib/dates";
import { div, round2, toDec } from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import { nextProductSku } from "@/lib/services/product";
import { standardFactor, toBase, validateQty } from "@/lib/units-core";

export type ImportEntityType = "products" | "customers" | "suppliers";

export interface ImportUnitSpec {
  unitId: string;
  unitNameBn: string;
  factor: string;
  salePrice: string | null;
  purchasePrice: string | null;
  isDefaultSale: boolean;
  isDefaultPurchase: boolean;
}

export interface ProductImportPreviewRow {
  rowNumber: number;
  mode: "CREATE" | "UPDATE";
  sku: string;
  name: string;
  nameBn: string | null;
  categoryName: string;
  brandName: string | null;
  baseUnitNameBn: string;
  minStock: string;
  unitsSummary: string;
  openingSummary: string;
  errors: string[];
  _parsed?: {
    sku: string | null;
    name: string;
    nameBn: string | null;
    categoryName: string;
    brandName: string | null;
    baseUnitId: string;
    minStock: string;
    isActive: boolean | null;
    units: ImportUnitSpec[];
    openingQtyBase: string | null;
    openingAvgCost: string | null;
  };
}

export interface PartyImportPreviewRow {
  rowNumber: number;
  mode: "CREATE" | "UPDATE";
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: string;
  errors: string[];
}

export interface ImportPreviewResult {
  type: ImportEntityType;
  totalRows: number;
  validRows: number;
  errorRows: number;
  productRows?: ProductImportPreviewRow[];
  partyRows?: PartyImportPreviewRow[];
}

export interface ImportCommitResult {
  type: ImportEntityType;
  createdCount: number;
  updatedCount: number;
  unchangedCount: number;
  openingStockCount: number;
}

const BD_PHONE_RE = /^01[3-9]\d{8}$/;

export const PRODUCT_HEADERS = [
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
  "শুরুর স্টক পরিমাণ",
  "শুরুর স্টক ইউনিট",
  "শুরুর স্টক একক খরচ",
] as const;

export const CUSTOMER_HEADERS = [
  "নাম *",
  "ফোন (01XXXXXXXXX)",
  "ঠিকানা",
  "শুরুর বাকি (৳)",
] as const;

export const SUPPLIER_HEADERS = [
  "নাম *",
  "ফোন (01XXXXXXXXX)",
  "ঠিকানা",
  "শুরুর দেনা (৳)",
] as const;

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value).trim();
  if (typeof value === "boolean") return value ? "true" : "false";
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "object") {
    if ("text" in value && typeof value.text === "string") {
      return value.text.trim();
    }
    if (
      "result" in value &&
      value.result !== undefined &&
      value.result !== null
    ) {
      return String(value.result).trim();
    }
    if ("richText" in value && Array.isArray(value.richText)) {
      return value.richText
        .map((r) => r.text ?? "")
        .join("")
        .trim();
    }
  }
  return String(value).trim();
}

function parseOptionalNonNegDecimal(
  raw: string,
  fieldLabel: string,
  errors: string[],
): Decimal | null {
  if (!raw) return null;
  try {
    const d = new Decimal(raw);
    if (!d.isFinite() || d.lt(0)) {
      errors.push(`${fieldLabel} শূন্য বা ধনাত্মক সংখ্যা হতে হবে`);
      return null;
    }
    return d;
  } catch {
    errors.push(`${fieldLabel} সঠিক সংখ্যা নয়`);
    return null;
  }
}

function parseOptionalActiveFlag(raw: string): boolean | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "হ্যাঁ" || s === "yes" || s === "true" || s === "1" || s === "সক্রিয়") {
    return true;
  }
  if (s === "না" || s === "no" || s === "false" || s === "0" || s === "নিষ্ক্রিয়") {
    return false;
  }
  return null;
}

function buildHeaderIndex(ws: ExcelJS.Worksheet): Map<string, number> {
  const map = new Map<string, number>();
  const headerRow = ws.getRow(1);
  headerRow.eachCell((cell, colNumber) => {
    const text = cellToString(cell.value).toLowerCase();
    if (text && !map.has(text)) {
      map.set(text, colNumber);
    }
  });
  return map;
}

function readByHeader(
  row: ExcelJS.Row,
  headerMap: Map<string, number>,
  aliases: readonly string[],
  fallbackCol?: number,
): string {
  for (const alias of aliases) {
    const col = headerMap.get(alias.toLowerCase());
    if (col !== undefined) {
      return cellToString(row.getCell(col).value);
    }
  }
  if (fallbackCol !== undefined) {
    return cellToString(row.getCell(fallbackCol).value);
  }
  return "";
}

export async function generateImportTemplate(
  type: ImportEntityType,
): Promise<Buffer> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ফারদিন স্টোর";
  wb.created = new Date();

  if (type === "products") {
    const ws = wb.addWorksheet("প্রোডাক্ট");
    const headerRow = ws.addRow([...PRODUCT_HEADERS]);
    headerRow.font = { bold: true };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE8F0FE" },
      };
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];

    ws.addRow([
      "",
      "1.5 RM House Wire",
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
    ]);
    ws.addRow([
      "",
      "One-Way Switch",
      "ওয়ান-ওয়ে সুইচ",
      "সুইচ ও সকেট",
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
    ]);

    PRODUCT_HEADERS.forEach((_, idx) => {
      ws.getColumn(idx + 1).width = idx < 4 ? 22 : 16;
    });
  } else if (type === "customers") {
    const ws = wb.addWorksheet("কাস্টমার");
    const headerRow = ws.addRow([...CUSTOMER_HEADERS]);
    headerRow.font = { bold: true };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE8F0FE" },
      };
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.addRow(["রহিম ইলেকট্রিশিয়ান", "01711000011", "মিরপুর, ঢাকা", 500]);
    ws.addRow(["জামাল হার্ডওয়্যার", "01811000022", "উত্তরা, ঢাকা", 0]);
    ws.columns = [
      { width: 26 },
      { width: 20 },
      { width: 28 },
      { width: 18 },
    ];
  } else {
    const ws = wb.addWorksheet("সাপ্লায়ার");
    const headerRow = ws.addRow([...SUPPLIER_HEADERS]);
    headerRow.font = { bold: true };
    headerRow.eachCell((cell) => {
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FFE8F0FE" },
      };
    });
    ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.addRow(["নবাবপুর কেবল হাউজ", "01712000033", "নবাবপুর, ঢাকা", 15000]);
    ws.addRow(["ডিজিটাল ইলেকট্রিক সাপ্লাই", "01912000044", "গুলিস্তান, ঢাকা", 0]);
    ws.columns = [
      { width: 28 },
      { width: 20 },
      { width: 28 },
      { width: 18 },
    ];
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrBuf);
}

interface UnitLookupRow {
  id: string;
  name: string;
  nameBn: string;
  symbol: string;
  dimension: UnitDimension;
  toStandard: Decimal | string | number;
  isStandard: boolean;
  allowFraction: boolean;
}

function buildUnitMatcher(units: readonly UnitLookupRow[]) {
  const map = new Map<string, UnitLookupRow>();
  for (const u of units) {
    map.set(u.name.trim().toLowerCase(), u);
    map.set(u.nameBn.trim().toLowerCase(), u);
    map.set(u.symbol.trim().toLowerCase(), u);
  }
  return (key: string) => map.get(key.trim().toLowerCase()) ?? null;
}

function normalizePhone(raw: string): string {
  const cleaned = raw.replace(/[\s-]/g, "");
  if (/^1[3-9]\d{8}$/.test(cleaned)) {
    return `0${cleaned}`;
  }
  return cleaned;
}

function sameMoney(
  a: { toString(): string } | string | number | null | undefined,
  b: string | null | undefined,
): boolean {
  const aEmpty = a === null || a === undefined || String(a).trim() === "";
  const bEmpty = b === null || b === undefined || String(b).trim() === "";
  if (aEmpty && bEmpty) return true;
  if (aEmpty || bEmpty) return false;
  return round2(a!).eq(round2(b!));
}

function sameDecimal(
  a: { toString(): string } | string | number,
  b: string,
  places: number,
): boolean {
  return toDec(a)
    .toDecimalPlaces(places, Decimal.ROUND_HALF_UP)
    .eq(toDec(b).toDecimalPlaces(places, Decimal.ROUND_HALF_UP));
}

export async function parseAndValidateImport(
  type: ImportEntityType,
  fileBuffer: Buffer | Uint8Array,
  prismaClient: typeof db = db,
): Promise<ImportPreviewResult> {
  const ExcelJS = await loadExcelJS();
  const wb = new ExcelJS.Workbook();
  const nodeBuf = Buffer.isBuffer(fileBuffer)
    ? fileBuffer
    : Buffer.from(fileBuffer);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(nodeBuf as any);

  const ws = wb.worksheets[0];
  if (!ws) {
    throw new Error("Excel ফাইলে কোনো শিট (Worksheet) পাওয়া যায়নি");
  }

  const headerMap = buildHeaderIndex(ws);

  if (type === "products") {
    const [units, existingProducts] = await Promise.all([
      prismaClient.unit.findMany(),
      prismaClient.product.findMany({
        select: { id: true, sku: true },
      }),
    ]);

    const findUnit = buildUnitMatcher(units);
    const existingSkuSet = new Set(
      existingProducts.map((p) => p.sku.trim().toUpperCase()),
    );
    const seenSkus = new Set<string>();
    const hasExtra3Col = headerMap.has("অতিরিক্ত ইউনিট ৩");

    const rows: ProductImportPreviewRow[] = [];

    for (let r = 2; r <= ws.rowCount; r++) {
      const row = ws.getRow(r);

      const skuRaw = readByHeader(
        row,
        headerMap,
        ["SKU (ঐচ্ছিক)", "SKU *", "SKU"],
        1,
      );
      const name = readByHeader(
        row,
        headerMap,
        ["পণ্যের নাম (ইংরেজি) *", "পণ্যের নাম (ইংরেজি)"],
        2,
      );
      const nameBnRaw = readByHeader(row, headerMap, ["পণ্যের নাম (বাংলা)"], 3);
      const categoryName = readByHeader(
        row,
        headerMap,
        ["ক্যাটাগরি *", "ক্যাটাগরি"],
        4,
      );
      const brandNameRaw = readByHeader(row, headerMap, ["ব্র্যান্ড"], 5);
      const baseUnitRaw = readByHeader(
        row,
        headerMap,
        ["বেস ইউনিট *", "বেস ইউনিট"],
        6,
      );
      const minStockRaw = readByHeader(row, headerMap, ["ন্যূনতম স্টক"], 7);
      const baseSaleRaw = readByHeader(row, headerMap, ["বেস বিক্রয় মূল্য"], 8);
      const basePurchaseRaw = readByHeader(
        row,
        headerMap,
        ["বেস ক্রয় মূল্য"],
        9,
      );

      const extra1Name = readByHeader(row, headerMap, ["অতিরিক্ত ইউনিট ১"], 10);
      const extra1FactorRaw = readByHeader(row, headerMap, ["ফ্যাক্টর ১"], 11);
      const extra1SaleRaw = readByHeader(row, headerMap, ["বিক্রয় মূল্য ১"], 12);
      const extra1PurchaseRaw = readByHeader(
        row,
        headerMap,
        ["ক্রয় মূল্য ১"],
        13,
      );

      const extra2Name = readByHeader(row, headerMap, ["অতিরিক্ত ইউনিট ২"], 14);
      const extra2FactorRaw = readByHeader(row, headerMap, ["ফ্যাক্টর ২"], 15);
      const extra2SaleRaw = readByHeader(row, headerMap, ["বিক্রয় মূল্য ২"], 16);
      const extra2PurchaseRaw = readByHeader(
        row,
        headerMap,
        ["ক্রয় মূল্য ২"],
        17,
      );

      const extra3Name = hasExtra3Col
        ? readByHeader(row, headerMap, ["অতিরিক্ত ইউনিট ৩"], 18)
        : "";
      const extra3FactorRaw = hasExtra3Col
        ? readByHeader(row, headerMap, ["ফ্যাক্টর ৩"], 19)
        : "";
      const extra3SaleRaw = hasExtra3Col
        ? readByHeader(row, headerMap, ["বিক্রয় মূল্য ৩"], 20)
        : "";
      const extra3PurchaseRaw = hasExtra3Col
        ? readByHeader(row, headerMap, ["ক্রয় মূল্য ৩"], 21)
        : "";

      const openingQtyRaw = readByHeader(
        row,
        headerMap,
        ["শুরুর স্টক পরিমাণ"],
        hasExtra3Col ? undefined : 18,
      );
      const openingUnitRaw = readByHeader(
        row,
        headerMap,
        ["শুরুর স্টক ইউনিট"],
        hasExtra3Col ? undefined : 19,
      );
      const openingCostRaw = readByHeader(
        row,
        headerMap,
        ["শুরুর স্টক একক খরচ"],
        hasExtra3Col ? undefined : 20,
      );
      const activeRaw = readByHeader(row, headerMap, ["সক্রিয়"]);

      if (
        !skuRaw &&
        !name &&
        !nameBnRaw &&
        !categoryName &&
        !baseUnitRaw &&
        !openingQtyRaw
      ) {
        continue;
      }

      const errors: string[] = [];
      const sku = skuRaw.toUpperCase();
      let mode: "CREATE" | "UPDATE" = "CREATE";
      if (sku) {
        if (seenSkus.has(sku)) {
          errors.push(`ডুপ্লিকেট SKU (${sku}) এই ফাইলেই আছে`);
        } else {
          seenSkus.add(sku);
        }
        if (existingSkuSet.has(sku)) {
          mode = "UPDATE";
        } else {
          errors.push("এই SKU পাওয়া যায়নি, নতুন পণ্যের জন্য ঘর খালি রাখুন");
        }
      }

      if (!name) errors.push("পণ্যের নাম (ইংরেজি) আবশ্যক");
      if (!categoryName) errors.push("ক্যাটাগরি আবশ্যক");

      const baseUnit = baseUnitRaw ? findUnit(baseUnitRaw) : null;
      if (!baseUnitRaw) {
        errors.push("বেস ইউনিট আবশ্যক");
      } else if (!baseUnit) {
        errors.push(`অজানা বেস ইউনিট: "${baseUnitRaw}"`);
      } else if (!baseUnit.isStandard) {
        errors.push(
          `"${baseUnit.nameBn}" প্যাক ইউনিট — বেস ইউনিট হিসেবে স্ট্যান্ডার্ড ইউনিট দিন`,
        );
      }

      const minStockDec =
        parseOptionalNonNegDecimal(minStockRaw, "ন্যূনতম স্টক", errors) ??
        new Decimal(0);
      const baseSaleDec = parseOptionalNonNegDecimal(
        baseSaleRaw,
        "বেস বিক্রয় মূল্য",
        errors,
      );
      const basePurchaseDec = parseOptionalNonNegDecimal(
        basePurchaseRaw,
        "বেস ক্রয় মূল্য",
        errors,
      );

      const unitSpecs: ImportUnitSpec[] = [];
      const usedUnitIds = new Set<string>();

      if (baseUnit) {
        usedUnitIds.add(baseUnit.id);
        unitSpecs.push({
          unitId: baseUnit.id,
          unitNameBn: baseUnit.nameBn,
          factor: "1",
          salePrice: baseSaleDec ? round2(baseSaleDec).toFixed(2) : null,
          purchasePrice: basePurchaseDec
            ? round2(basePurchaseDec).toFixed(2)
            : null,
          isDefaultSale: true,
          isDefaultPurchase: true,
        });
      }

      const extraInputs = [
        {
          idx: 1,
          name: extra1Name,
          factor: extra1FactorRaw,
          sale: extra1SaleRaw,
          purchase: extra1PurchaseRaw,
        },
        {
          idx: 2,
          name: extra2Name,
          factor: extra2FactorRaw,
          sale: extra2SaleRaw,
          purchase: extra2PurchaseRaw,
        },
        {
          idx: 3,
          name: extra3Name,
          factor: extra3FactorRaw,
          sale: extra3SaleRaw,
          purchase: extra3PurchaseRaw,
        },
      ];

      let hasPackDefaultPurchase = false;

      for (const ex of extraInputs) {
        if (!ex.name) continue;
        const unit = findUnit(ex.name);
        if (!unit) {
          errors.push(`অতিরিক্ত ইউনিট ${ex.idx} অজানা: "${ex.name}"`);
          continue;
        }
        if (usedUnitIds.has(unit.id)) {
          errors.push(`ডুপ্লিকেট ইউনিট: "${unit.nameBn}"`);
          continue;
        }
        if (baseUnit) {
          if (
            unit.dimension !== "PACK" &&
            unit.dimension !== baseUnit.dimension
          ) {
            errors.push(
              `"${unit.nameBn}" ইউনিটটি বেস ইউনিট "${baseUnit.nameBn}" এর সাথে সামঞ্জস্যপূর্ণ নয়`,
            );
            continue;
          }

          let factorDec: Decimal | null = null;
          if (
            unit.dimension !== "PACK" &&
            unit.dimension === baseUnit.dimension
          ) {
            factorDec = standardFactor(unit, baseUnit);
          } else {
            if (!ex.factor) {
              errors.push(`"${unit.nameBn}" এর জন্য ফ্যাক্টর আবশ্যক`);
            } else {
              try {
                const parsedF = new Decimal(ex.factor);
                if (!parsedF.isFinite() || parsedF.lte(0)) {
                  errors.push(
                    `"${unit.nameBn}" এর ফ্যাক্টর শূন্যের বেশি হতে হবে`,
                  );
                } else {
                  factorDec = parsedF;
                }
              } catch {
                errors.push(`"${unit.nameBn}" এর ফ্যাক্টর সঠিক সংখ্যা নয়`);
              }
            }
          }

          const exSale = parseOptionalNonNegDecimal(
            ex.sale,
            `বিক্রয় মূল্য ${ex.idx}`,
            errors,
          );
          const exPurchase = parseOptionalNonNegDecimal(
            ex.purchase,
            `ক্রয় মূল্য ${ex.idx}`,
            errors,
          );

          if (factorDec) {
            usedUnitIds.add(unit.id);
            const makeDefaultPurchase =
              unit.dimension === "PACK" && !hasPackDefaultPurchase;
            if (makeDefaultPurchase && unitSpecs.length > 0) {
              unitSpecs[0].isDefaultPurchase = false;
              hasPackDefaultPurchase = true;
            }
            unitSpecs.push({
              unitId: unit.id,
              unitNameBn: unit.nameBn,
              factor: factorDec
                .toDecimalPlaces(6, Decimal.ROUND_HALF_UP)
                .toString(),
              salePrice: exSale ? round2(exSale).toFixed(2) : null,
              purchasePrice: exPurchase ? round2(exPurchase).toFixed(2) : null,
              isDefaultSale: false,
              isDefaultPurchase: makeDefaultPurchase,
            });
          }
        }
      }

      let openingQtyBase: string | null = null;
      let openingAvgCost: string | null = null;
      let openingSummary =
        mode === "UPDATE" ? "অপরিবর্তিত (স্টক বদলাবে না)" : "—";

      if (openingQtyRaw) {
        const openQtyParsed = parseOptionalNonNegDecimal(
          openingQtyRaw,
          "শুরুর স্টক পরিমাণ",
          errors,
        );
        if (openQtyParsed && openQtyParsed.gt(0)) {
          const openUnit = openingUnitRaw
            ? findUnit(openingUnitRaw)
            : baseUnit;
          if (!openUnit) {
            errors.push(`শুরুর স্টক ইউনিট অজানা: "${openingUnitRaw}"`);
          } else {
            const matchedSpec = unitSpecs.find((u) => u.unitId === openUnit.id);
            if (!matchedSpec) {
              errors.push(
                `শুরুর স্টক ইউনিট "${openUnit.nameBn}" এই প্রোডাক্টের ইউনিট তালিকায় নেই`,
              );
            } else {
              try {
                validateQty(openQtyParsed, openUnit);
              } catch (err) {
                errors.push(
                  err instanceof Error
                    ? err.message
                    : "শুরুর স্টক পরিমাণ সঠিক নয়",
                );
              }

              const costPerUnit =
                parseOptionalNonNegDecimal(
                  openingCostRaw,
                  "শুরুর স্টক একক খরচ",
                  errors,
                ) ?? new Decimal(0);

              const qtyBase = toBase(
                openQtyParsed,
                matchedSpec.factor,
              ).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
              const avgCost = round2(div(costPerUnit, matchedSpec.factor));

              if (mode === "UPDATE") {
                openingSummary = "আগে থেকে আছে (স্টক অপরিবর্তিত)";
              } else {
                openingQtyBase = qtyBase.toFixed(3);
                openingAvgCost = avgCost.toFixed(2);
                openingSummary = `${openQtyParsed.toString()} ${openUnit.nameBn} (= ${qtyBase.toString()} ${baseUnit?.nameBn ?? ""}, গড় ৳${avgCost.toFixed(2)})`;
              }
            }
          }
        }
      }

      rows.push({
        rowNumber: r,
        mode,
        sku: sku || "স্বয়ংক্রিয়",
        name,
        nameBn: nameBnRaw || null,
        categoryName,
        brandName: brandNameRaw || null,
        baseUnitNameBn: baseUnit?.nameBn ?? baseUnitRaw,
        minStock: minStockDec
          .toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
          .toString(),
        unitsSummary: unitSpecs
          .map(
            (u) =>
              `${u.unitNameBn}${u.factor !== "1" ? ` (×${u.factor})` : ""}`,
          )
          .join(", "),
        openingSummary,
        errors,
        _parsed:
          errors.length === 0 && baseUnit
            ? {
                sku: sku || null,
                name,
                nameBn: nameBnRaw || null,
                categoryName,
                brandName: brandNameRaw || null,
                baseUnitId: baseUnit.id,
                minStock: minStockDec
                  .toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
                  .toFixed(3),
                isActive: parseOptionalActiveFlag(activeRaw),
                units: unitSpecs,
                openingQtyBase,
                openingAvgCost,
              }
            : undefined,
      });
    }

    const errorRows = rows.filter((r) => r.errors.length > 0).length;
    return {
      type,
      totalRows: rows.length,
      validRows: rows.length - errorRows,
      errorRows,
      productRows: rows,
    };
  }

  // Customers or Suppliers
  const existingPhones = new Set<string>();
  const existingNamesNoPhone = new Set<string>();

  if (type === "customers") {
    const existing = await prismaClient.customer.findMany({
      where: { isWalkIn: false },
      select: { name: true, phone: true },
    });
    for (const c of existing) {
      if (c.phone) existingPhones.add(c.phone.trim());
      else existingNamesNoPhone.add(c.name.trim().toLowerCase());
    }
  } else {
    const existing = await prismaClient.supplier.findMany({
      select: { name: true, phone: true },
    });
    for (const s of existing) {
      if (s.phone) existingPhones.add(s.phone.trim());
      else existingNamesNoPhone.add(s.name.trim().toLowerCase());
    }
  }

  const seenPhones = new Set<string>();
  const partyRows: PartyImportPreviewRow[] = [];

  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    const name = readByHeader(row, headerMap, ["নাম *", "নাম"], 1);
    const phoneRaw = readByHeader(
      row,
      headerMap,
      ["ফোন (01XXXXXXXXX)", "ফোন"],
      2,
    );
    const address = readByHeader(row, headerMap, ["ঠিকানা"], 3);
    const openingRaw = readByHeader(
      row,
      headerMap,
      type === "customers"
        ? ["শুরুর বাকি (৳)", "বর্তমান বাকি (৳)"]
        : ["শুরুর দেনা (৳)", "বর্তমান দেনা (৳)"],
      4,
    );

    if (!name && !phoneRaw && !address && !openingRaw) continue;

    const errors: string[] = [];
    if (!name) errors.push("নাম আবশ্যক");

    const phone = phoneRaw ? normalizePhone(phoneRaw) : null;
    if (phone) {
      if (!BD_PHONE_RE.test(phone)) {
        errors.push(
          `সঠিক বাংলাদেশি ফোন নম্বর দিন (01XXXXXXXXX): "${phoneRaw}"`,
        );
      } else if (seenPhones.has(phone)) {
        errors.push(`ডুপ্লিকেট ফোন নম্বর (${phone}) এই ফাইলেই আছে`);
      } else {
        seenPhones.add(phone);
      }
    }

    const openingDec =
      parseOptionalNonNegDecimal(
        openingRaw,
        type === "customers" ? "শুরুর বাকি" : "শুরুর দেনা",
        errors,
      ) ?? new Decimal(0);

    const isUpdate = phone
      ? existingPhones.has(phone)
      : Boolean(name) && existingNamesNoPhone.has(name.toLowerCase());

    partyRows.push({
      rowNumber: r,
      mode: isUpdate ? "UPDATE" : "CREATE",
      name,
      phone,
      address: address || null,
      openingBalance: round2(openingDec).toFixed(2),
      errors,
    });
  }

  const errorRows = partyRows.filter((r) => r.errors.length > 0).length;
  return {
    type,
    totalRows: partyRows.length,
    validRows: partyRows.length - errorRows,
    errorRows,
    partyRows,
  };
}

export async function commitImport(
  type: ImportEntityType,
  fileBuffer: Buffer | Uint8Array,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<ImportCommitResult> {
  const preview = await parseAndValidateImport(type, fileBuffer, prismaClient);

  if (preview.totalRows === 0) {
    throw new Error("ফাইলে ইমপোর্ট করার মতো কোনো সারি পাওয়া যায়নি");
  }
  if (preview.errorRows > 0) {
    throw new Error(
      `${preview.errorRows} টি সারিতে ত্রুটি রয়েছে — সব ত্রুটি ঠিক না করা পর্যন্ত ইমপোর্ট করা যাবে না`,
    );
  }

  const now = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    let createdCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;
    let openingStockCount = 0;

    if (type === "products" && preview.productRows) {
      const [categories, brands] = await Promise.all([
        tx.category.findMany({ select: { id: true, name: true } }),
        tx.brand.findMany({ select: { id: true, name: true } }),
      ]);
      const catByLower = new Map(
        categories.map((c) => [c.name.trim().toLowerCase(), c.id]),
      );
      const brandByLower = new Map(
        brands.map((b) => [b.name.trim().toLowerCase(), b.id]),
      );

      for (const row of preview.productRows) {
        const parsed = row._parsed!;
        const catKey = parsed.categoryName.trim().toLowerCase();
        let categoryId = catByLower.get(catKey);
        if (!categoryId) {
          const createdCat = await tx.category.create({
            data: { name: parsed.categoryName.trim() },
          });
          categoryId = createdCat.id;
          catByLower.set(catKey, categoryId);
        }

        let brandId: string | null = null;
        if (parsed.brandName) {
          const brandKey = parsed.brandName.trim().toLowerCase();
          brandId = brandByLower.get(brandKey) ?? null;
          if (!brandId) {
            const createdBrand = await tx.brand.create({
              data: { name: parsed.brandName.trim() },
            });
            brandId = createdBrand.id;
            brandByLower.set(brandKey, brandId);
          }
        }

        const existing = parsed.sku
          ? await tx.product.findUnique({
              where: { sku: parsed.sku },
              include: {
                productUnits: true,
              },
            })
          : null;

        if (existing) {
          // Check if anything actually changed — NEVER touch stockQty or avgCost!
          const nextIsActive =
            parsed.isActive !== null ? parsed.isActive : existing.isActive;
          const productFieldsChanged =
            existing.name !== parsed.name ||
            (existing.nameBn ?? null) !== parsed.nameBn ||
            existing.categoryId !== categoryId ||
            (existing.brandId ?? null) !== brandId ||
            !sameDecimal(existing.minStock, parsed.minStock, 3) ||
            existing.isActive !== nextIsActive;

          const existingUnitMap = new Map(
            (existing.productUnits ?? []).map((pu) => [pu.unitId, pu]),
          );
          const unitsToUpsert = parsed.units.filter((u) => {
            const prev = existingUnitMap.get(u.unitId);
            if (!prev) return true;
            return (
              !sameDecimal(prev.factor, u.factor, 6) ||
              !sameMoney(prev.salePrice, u.salePrice) ||
              !sameMoney(prev.purchasePrice, u.purchasePrice)
            );
          });

          if (!productFieldsChanged && unitsToUpsert.length === 0) {
            unchangedCount += 1;
            continue;
          }

          if (productFieldsChanged) {
            await tx.product.update({
              where: { id: existing.id },
              data: {
                name: parsed.name,
                nameBn: parsed.nameBn,
                categoryId,
                brandId,
                minStock: parsed.minStock,
                isActive: nextIsActive,
              },
            });
          }

          for (const u of unitsToUpsert) {
            await tx.productUnit.upsert({
              where: {
                productId_unitId: {
                  productId: existing.id,
                  unitId: u.unitId,
                },
              },
              update: {
                factor: u.factor,
                salePrice: u.salePrice,
                purchasePrice: u.purchasePrice,
              },
              create: {
                productId: existing.id,
                unitId: u.unitId,
                factor: u.factor,
                salePrice: u.salePrice,
                purchasePrice: u.purchasePrice,
                isDefaultSale: u.isDefaultSale,
                isDefaultPurchase: u.isDefaultPurchase,
              },
            });
          }
          updatedCount += 1;
        } else {
          const hasOpen =
            parsed.openingQtyBase !== null &&
            toDec(parsed.openingQtyBase).gt(0);

          const generatedSku = await nextProductSku(tx);

          const product = await tx.product.create({
            data: {
              sku: generatedSku,
              name: parsed.name,
              nameBn: parsed.nameBn,
              categoryId,
              brandId,
              baseUnitId: parsed.baseUnitId,
              minStock: parsed.minStock,
              stockQty: hasOpen ? parsed.openingQtyBase! : "0.000",
              avgCost: hasOpen ? (parsed.openingAvgCost ?? "0.00") : "0.00",
              isActive: parsed.isActive ?? true,
              productUnits: {
                create: parsed.units.map((u) => ({
                  unitId: u.unitId,
                  factor: u.factor,
                  salePrice: u.salePrice,
                  purchasePrice: u.purchasePrice,
                  isDefaultSale: u.isDefaultSale,
                  isDefaultPurchase: u.isDefaultPurchase,
                })),
              },
            },
          });

          if (hasOpen) {
            await tx.stockMovement.create({
              data: {
                productId: product.id,
                date: now,
                type: "OPENING",
                qtyBase: parsed.openingQtyBase!,
                costPerBase: parsed.openingAvgCost ?? "0.00",
                balanceAfter: parsed.openingQtyBase!,
                refType: "BULK_IMPORT",
                refId: product.id,
                note: "বাল্ক ইমপোর্ট শুরুর স্টক",
                createdById: actorId,
              },
            });
            openingStockCount += 1;
          }
          createdCount += 1;
        }
      }
    } else if (type === "customers" && preview.partyRows) {
      for (const row of preview.partyRows) {
        const existing = row.phone
          ? await tx.customer.findUnique({ where: { phone: row.phone } })
          : await tx.customer.findFirst({
              where: {
                name: { equals: row.name, mode: "insensitive" },
                phone: null,
                isWalkIn: false,
              },
            });

        if (existing) {
          const changed =
            existing.name !== row.name ||
            (existing.address ?? null) !== row.address;
          if (!changed) {
            unchangedCount += 1;
            continue;
          }
          await tx.customer.update({
            where: { id: existing.id },
            data: {
              name: row.name,
              address: row.address,
            },
          });
          updatedCount += 1;
        } else {
          await tx.customer.create({
            data: {
              name: row.name,
              phone: row.phone,
              address: row.address,
              openingBalance: row.openingBalance,
              balance: row.openingBalance,
              isWalkIn: false,
              isActive: true,
            },
          });
          createdCount += 1;
        }
      }
    } else if (type === "suppliers" && preview.partyRows) {
      for (const row of preview.partyRows) {
        const existing = row.phone
          ? await tx.supplier.findFirst({ where: { phone: row.phone } })
          : await tx.supplier.findFirst({
              where: {
                name: { equals: row.name, mode: "insensitive" },
                phone: null,
              },
            });

        if (existing) {
          const changed =
            existing.name !== row.name ||
            (existing.address ?? null) !== row.address;
          if (!changed) {
            unchangedCount += 1;
            continue;
          }
          await tx.supplier.update({
            where: { id: existing.id },
            data: {
              name: row.name,
              address: row.address,
            },
          });
          updatedCount += 1;
        } else {
          await tx.supplier.create({
            data: {
              name: row.name,
              phone: row.phone,
              address: row.address,
              openingBalance: row.openingBalance,
              balance: row.openingBalance,
              isActive: true,
            },
          });
          createdCount += 1;
        }
      }
    }

    if (createdCount > 0 || updatedCount > 0) {
      await writeAuditLog(tx, {
        userId: actorId,
        action: "BULK_IMPORT",
        entity:
          type === "products"
            ? "Product"
            : type === "customers"
              ? "Customer"
              : "Supplier",
        entityId: `import-${type}-${now.getTime()}`,
        after: {
          type,
          createdCount,
          updatedCount,
          unchangedCount,
          openingStockCount,
        },
      });
    }

    return {
      type,
      createdCount,
      updatedCount,
      unchangedCount,
      openingStockCount,
    };
  });
}
