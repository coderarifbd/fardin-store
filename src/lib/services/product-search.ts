import { subDays } from "date-fns";
import { Prisma, type Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dhakaNow } from "@/lib/dates";
import { mul, round2, toDec } from "@/lib/money";
import { computeProfitPctOverCost } from "@/lib/purchase-pricing";
import {
  digitVariants,
  expandSearchTokenVariants,
  normalizeCompactCode,
  normalizeSearchText,
  rankProductMatches,
  tokenizeQuery,
  type SearchableProductFields,
} from "@/lib/search-utils";
import { formatStock } from "@/lib/units-core";

export interface SmartSearchProductUnit {
  unitId: string;
  name: string;
  nameBn: string;
  factor: string;
  allowFraction: boolean;
  salePrice: string | null;
  computedSalePrice: string | null;
  purchasePrice?: string | null;
  isDefaultSale: boolean;
  isDefaultPurchase: boolean;
}

export interface SmartSearchProductResult {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  brandName: string | null;
  categoryName: string;
  baseUnitId: string;
  baseUnitNameBn: string;
  stockQty: string;
  minStock: string;
  stockDisplay: string;
  isLowStock: boolean;
  /** Strictly omitted for CASHIER on the server (never serialized to CASHIER) */
  avgCost?: string;
  /** Default sale unit landed/avg cost = avgCost * defaultUnit.factor; omitted for CASHIER */
  defaultUnitCost?: string;
  /** Default sale unit margin % over cost; omitted for CASHIER */
  defaultUnitMarginPct?: string | null;
  defaultSalePrice: string | null;
  defaultSaleUnitNameBn: string;
  units: SmartSearchProductUnit[];
}

interface CandidateRow {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  brandName: string | null;
  categoryName: string | null;
}

const DEFAULT_LIMIT = 20;

function computeUnitSalePrice(
  unitSalePrice: Prisma.Decimal | null,
  baseSalePrice: Prisma.Decimal | null,
  factor: Prisma.Decimal,
): string | null {
  if (unitSalePrice !== null && unitSalePrice !== undefined) {
    return round2(unitSalePrice).toFixed(2);
  }
  if (baseSalePrice !== null && baseSalePrice !== undefined) {
    return round2(mul(baseSalePrice, factor)).toFixed(2);
  }
  return null;
}

/**
 * Fetches candidate product IDs from PostgreSQL using pg_trgm similarity
 * and Bangla/English-digit-normalized ILIKE predicates across:
 *   products(name, nameBn, sku, barcode), brands(name), categories(name)
 *
 * Returns candidate rows + 30-day sales tie-break map, ranked by relevance.
 */
export async function smartSearchProductIds(
  rawQuery: string,
  opts?: {
    activeOnly?: boolean;
    limit?: number;
    prismaClient?: typeof db;
  },
): Promise<string[]> {
  const prismaClient = opts?.prismaClient ?? db;
  const activeOnly = opts?.activeOnly ?? false;
  const limit = opts?.limit ?? 200;

  const normQuery = normalizeSearchText(rawQuery);
  const tokens = tokenizeQuery(rawQuery);
  if (!normQuery || tokens.length === 0) return [];

  const compact = normalizeCompactCode(rawQuery);
  const queryVariants = digitVariants(normQuery);

  // Build OR clauses so any token match (in English or Bangla digits) OR pg_trgm similarity brings the row in as a candidate
  const orClauses: Prisma.Sql[] = [];

  for (const v of queryVariants) {
    const likeFull = `%${v}%`;
    orClauses.push(Prisma.sql`p."name" ILIKE ${likeFull}`);
    orClauses.push(Prisma.sql`p."nameBn" ILIKE ${likeFull}`);
    orClauses.push(Prisma.sql`p."sku" ILIKE ${likeFull}`);
    orClauses.push(Prisma.sql`p."barcode" ILIKE ${likeFull}`);
    orClauses.push(Prisma.sql`b."name" ILIKE ${likeFull}`);
    orClauses.push(Prisma.sql`c."name" ILIKE ${likeFull}`);
    if (v.length >= 3) {
      orClauses.push(Prisma.sql`word_similarity(${v}, p."name") >= 0.3`);
      orClauses.push(
        Prisma.sql`word_similarity(${v}, COALESCE(p."nameBn", '')) >= 0.3`,
      );
      orClauses.push(
        Prisma.sql`word_similarity(${v}, COALESCE(b."name", '')) >= 0.3`,
      );
      orClauses.push(
        Prisma.sql`word_similarity(${v}, COALESCE(c."name", '')) >= 0.3`,
      );
    }
  }

  if (compact.length >= 2) {
    const likeCompact = `%${compact}%`;
    orClauses.push(
      Prisma.sql`REPLACE(REPLACE(p."sku", '-', ''), ' ', '') ILIKE ${likeCompact}`,
    );
    orClauses.push(
      Prisma.sql`REPLACE(REPLACE(COALESCE(p."barcode", ''), '-', ''), ' ', '') ILIKE ${likeCompact}`,
    );
  }

  for (const token of tokens) {
    for (const tv of expandSearchTokenVariants(token)) {
      const likeTok = `%${tv}%`;
      orClauses.push(Prisma.sql`p."name" ILIKE ${likeTok}`);
      orClauses.push(Prisma.sql`p."nameBn" ILIKE ${likeTok}`);
      orClauses.push(Prisma.sql`p."sku" ILIKE ${likeTok}`);
      orClauses.push(Prisma.sql`p."barcode" ILIKE ${likeTok}`);
      orClauses.push(Prisma.sql`b."name" ILIKE ${likeTok}`);
      orClauses.push(Prisma.sql`c."name" ILIKE ${likeTok}`);
      if (tv.length >= 3) {
        orClauses.push(Prisma.sql`word_similarity(${tv}, p."name") >= 0.32`);
        orClauses.push(
          Prisma.sql`word_similarity(${tv}, COALESCE(p."nameBn", '')) >= 0.32`,
        );
        orClauses.push(
          Prisma.sql`word_similarity(${tv}, COALESCE(b."name", '')) >= 0.32`,
        );
      }
    }
  }

  const activeFilter = activeOnly
    ? Prisma.sql`p."isActive" = true AND `
    : Prisma.empty;

  const since30d = subDays(dhakaNow(), 30);

  let candidates: CandidateRow[];
  try {
    candidates = await prismaClient.$queryRaw<CandidateRow[]>(Prisma.sql`
      SELECT
        p."id",
        p."sku",
        p."barcode",
        p."name",
        p."nameBn",
        b."name" AS "brandName",
        c."name" AS "categoryName"
      FROM "products" p
      LEFT JOIN "brands" b ON b."id" = p."brandId"
      LEFT JOIN "categories" c ON c."id" = p."categoryId"
      WHERE ${activeFilter}(${Prisma.join(orClauses, " OR ")})
      LIMIT 250
    `);
  } catch {
    // Fallback if pg_trgm extension isn't available in a mock/test environment
    const fallbackRows = await prismaClient.product.findMany({
      where: activeOnly ? { isActive: true } : undefined,
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        nameBn: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
      },
      take: 250,
    });
    candidates = fallbackRows.map((r) => ({
      id: r.id,
      sku: r.sku,
      barcode: r.barcode,
      name: r.name,
      nameBn: r.nameBn,
      brandName: r.brand?.name ?? null,
      categoryName: r.category.name,
    }));
  }

  if (candidates.length === 0) return [];

  const candidateIds = candidates.map((c) => c.id);
  const recentSales = await prismaClient.saleItem.groupBy({
    by: ["productId"],
    where: {
      productId: { in: candidateIds },
      sale: { status: "POSTED", date: { gte: since30d } },
    },
    _count: { id: true },
  });
  const salesMap = new Map(recentSales.map((s) => [s.productId, s._count.id]));

  const searchable: SearchableProductFields[] = candidates.map((c) => ({
    ...c,
    sales30d: salesMap.get(c.id) ?? 0,
  }));

  return rankProductMatches(searchable, rawQuery, limit).map((r) => r.id);
}

/**
 * Full smart search returning hydrated product options (max 20) ranked by relevance.
 * - For OWNER / MANAGER: includes avgCost, defaultUnitCost, and defaultUnitMarginPct (and purchasePrice in purchase/stock mode).
 * - For CASHIER (or omitted role): completely omits all cost, margin, and purchasePrice keys from the response.
 */
export async function smartSearchProducts(
  rawQuery: string,
  opts?: {
    mode?: "pos" | "purchase" | "stock";
    activeOnly?: boolean;
    limit?: number;
    actorRole?: Role;
    prismaClient?: typeof db;
  },
): Promise<SmartSearchProductResult[]> {
  const prismaClient = opts?.prismaClient ?? db;
  const mode = opts?.mode ?? "pos";
  const activeOnly = opts?.activeOnly ?? true;
  const limit = Math.min(Math.max(1, opts?.limit ?? DEFAULT_LIMIT), 20);
  // Fail-closed: only OWNER and MANAGER ever receive cost/margin fields
  const canSeeCost =
    opts?.actorRole === "OWNER" || opts?.actorRole === "MANAGER";
  const includePurchasePrice = canSeeCost && mode !== "pos";

  const rankedIds = await smartSearchProductIds(rawQuery, {
    activeOnly,
    limit,
    prismaClient,
  });
  if (rankedIds.length === 0) return [];

  const [rows, setting] = await Promise.all([
    prismaClient.product.findMany({
      where: { id: { in: rankedIds } },
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        nameBn: true,
        baseUnitId: true,
        stockQty: true,
        minStock: true,
        avgCost: true,
        brand: { select: { name: true } },
        category: { select: { name: true } },
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          select: {
            unitId: true,
            factor: true,
            salePrice: true,
            purchasePrice: true,
            isDefaultSale: true,
            isDefaultPurchase: true,
            unit: {
              select: {
                id: true,
                name: true,
                nameBn: true,
                dimension: true,
                allowFraction: true,
              },
            },
          },
          orderBy: { factor: "asc" },
        },
      },
    }),
    prismaClient.setting.findFirst({
      select: { defaultSaleUnitMode: true },
    }),
  ]);

  const useBaseAsDefaultSale = setting?.defaultSaleUnitMode === "BASE_UNIT";
  const byId = new Map(rows.map((r) => [r.id, r]));

  const results: SmartSearchProductResult[] = [];
  for (const id of rankedIds) {
    const p = byId.get(id);
    if (!p) continue;

    const stockDec = toDec(p.stockQty);
    const minDec = toDec(p.minStock);
    const basePu = p.productUnits.find((u) => u.unitId === p.baseUnitId);
    const defaultSalePu = useBaseAsDefaultSale
      ? (basePu ?? p.productUnits[0])
      : (p.productUnits.find((u) => u.isDefaultSale) ??
        basePu ??
        p.productUnits[0]);

    const units: SmartSearchProductUnit[] = p.productUnits.map((pu) => {
      const unitObj: SmartSearchProductUnit = {
        unitId: pu.unitId,
        name: pu.unit.name,
        nameBn: pu.unit.nameBn,
        factor: toDec(pu.factor).toString(),
        allowFraction: pu.unit.allowFraction,
        salePrice: pu.salePrice ? pu.salePrice.toFixed(2) : null,
        computedSalePrice: computeUnitSalePrice(
          pu.salePrice,
          basePu?.salePrice ?? null,
          pu.factor,
        ),
        isDefaultSale: pu.unitId === defaultSalePu?.unitId,
        isDefaultPurchase: pu.isDefaultPurchase,
      };
      if (includePurchasePrice) {
        unitObj.purchasePrice = pu.purchasePrice
          ? pu.purchasePrice.toFixed(2)
          : null;
      }
      return unitObj;
    });

    const defaultUnitObj = units.find(
      (u) => u.unitId === defaultSalePu?.unitId,
    );

    const item: SmartSearchProductResult = {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      nameBn: p.nameBn,
      brandName: p.brand?.name ?? null,
      categoryName: p.category.name,
      baseUnitId: p.baseUnitId,
      baseUnitNameBn: p.baseUnit.nameBn,
      stockQty: stockDec.toString(),
      minStock: minDec.toString(),
      stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
      isLowStock: stockDec.lte(minDec),
      defaultSalePrice: defaultUnitObj?.computedSalePrice ?? null,
      defaultSaleUnitNameBn: defaultUnitObj?.nameBn ?? p.baseUnit.nameBn,
      units,
    };

    if (canSeeCost) {
      const avgCostStr = round2(p.avgCost).toFixed(2);
      const defaultFactor = defaultSalePu?.factor ?? 1;
      const defaultUnitCostDec = round2(mul(p.avgCost, defaultFactor));
      const marginDec =
        item.defaultSalePrice !== null
          ? computeProfitPctOverCost(item.defaultSalePrice, defaultUnitCostDec)
          : null;
      item.avgCost = avgCostStr;
      item.defaultUnitCost = defaultUnitCostDec.toFixed(2);
      item.defaultUnitMarginPct = marginDec ? marginDec.toFixed(1) : null;
    }

    results.push(item);
  }

  return results;
}
