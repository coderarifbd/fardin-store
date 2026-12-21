import Decimal from "decimal.js";
import type {
  MovementType,
  Prisma,
  Role,
  UnitDimension,
} from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dhakaNow } from "@/lib/dates";
import { div, mul, round2, toDec, type DecimalInput } from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import { smartSearchProductIds } from "@/lib/services/product-search";
import {
  formatStock,
  standardFactor,
  toBase,
  validateQty,
  type QtyUnitLike,
} from "@/lib/units";
import type {
  CreateProductInput,
  ProductUnitRowInput,
  UpdateProductInput,
} from "@/lib/validations/product";

export const PRODUCTS_PAGE_SIZE = 25;

export interface UnitMeta {
  id: string;
  name: string;
  nameBn: string;
  symbol: string;
  dimension: UnitDimension;
  toStandard: DecimalInput;
  isStandard: boolean;
  allowFraction: boolean;
}

export interface ResolvedProductUnit {
  unitId: string;
  factor: Decimal;
  salePrice: Decimal | null;
  purchasePrice: Decimal | null;
  isDefaultSale: boolean;
  isDefaultPurchase: boolean;
}

export interface OpeningStockResult {
  qtyBase: Decimal;
  costPerBase: Decimal;
}

export function computeOpeningStock(params: {
  qty: DecimalInput;
  unit: QtyUnitLike;
  factor: DecimalInput;
  costPerUnit: DecimalInput;
}): OpeningStockResult {
  const validQty = validateQty(params.qty, params.unit);
  const factorDec = toDec(params.factor);
  if (!factorDec.isFinite() || factorDec.lte(0)) {
    throw new Error("ইউনিট ফ্যাক্টর অবশ্যই শূন্যের বেশি হতে হবে");
  }
  const costDec = toDec(params.costPerUnit);
  if (!costDec.isFinite() || costDec.lt(0)) {
    throw new Error("ক্রয়মূল্য ০ বা তার বেশি হতে হবে");
  }

  const qtyBase = toBase(validQty, factorDec).toDecimalPlaces(
    3,
    Decimal.ROUND_HALF_UP,
  );
  const costPerBase = round2(div(costDec, factorDec));

  return { qtyBase, costPerBase };
}

export function resolveProductUnits(
  baseUnit: UnitMeta,
  rows: readonly ProductUnitRowInput[],
  unitsMap: Map<string, UnitMeta>,
): ResolvedProductUnit[] {
  const seen = new Set<string>();
  let hasBase = false;
  let defaultSaleCount = 0;
  let defaultPurchaseCount = 0;
  const resolved: ResolvedProductUnit[] = [];

  for (const row of rows) {
    if (seen.has(row.unitId)) {
      throw new Error("একই ইউনিট একাধিকবার যোগ করা যাবে না");
    }
    seen.add(row.unitId);

    const unit = unitsMap.get(row.unitId);
    if (!unit) {
      throw new Error("নির্বাচিত ইউনিট পাওয়া যায়নি");
    }

    let factor: Decimal;
    if (unit.id === baseUnit.id) {
      hasBase = true;
      factor = new Decimal(1);
    } else if (
      unit.dimension === baseUnit.dimension &&
      unit.isStandard &&
      baseUnit.isStandard
    ) {
      factor = standardFactor(unit, baseUnit);
    } else if (unit.dimension === "PACK") {
      factor = toDec(row.factor).toDecimalPlaces(6, Decimal.ROUND_HALF_UP);
      if (!factor.isFinite() || factor.lte(0)) {
        throw new Error(`${unit.nameBn} ইউনিটের ফ্যাক্টর শূন্যের বেশি হতে হবে`);
      }
    } else {
      throw new Error(
        `${unit.nameBn} ইউনিটটি বেস ইউনিট (${baseUnit.nameBn}) এর সাথে সামঞ্জস্যপূর্ণ নয়`,
      );
    }

    const salePrice =
      row.salePrice && row.salePrice.trim() !== ""
        ? round2(row.salePrice.trim())
        : null;
    const purchasePrice =
      row.purchasePrice && row.purchasePrice.trim() !== ""
        ? round2(row.purchasePrice.trim())
        : null;

    if (row.isDefaultSale) defaultSaleCount++;
    if (row.isDefaultPurchase) defaultPurchaseCount++;

    resolved.push({
      unitId: row.unitId,
      factor,
      salePrice,
      purchasePrice,
      isDefaultSale: row.isDefaultSale,
      isDefaultPurchase: row.isDefaultPurchase,
    });
  }

  if (!hasBase) {
    throw new Error("বেস ইউনিট তালিকায় অবশ্যই থাকতে হবে");
  }
  if (defaultSaleCount !== 1) {
    throw new Error("ঠিক একটি ডিফল্ট বিক্রয় ইউনিট নির্বাচন করুন");
  }
  if (defaultPurchaseCount !== 1) {
    throw new Error("ঠিক একটি ডিফল্ট ক্রয় ইউনিট নির্বাচন করুন");
  }

  return resolved;
}

export const PRODUCT_SKU_COUNTER_KEY = "product_sku";

/**
 * Formats a positive integer counter value into a product SKU:
 * 1 -> "P-0001", 5 -> "P-0005", 9999 -> "P-9999", 10000 -> "P-10000".
 */
export function formatProductSku(num: number): string {
  return `P-${String(num).padStart(4, "0")}`;
}

/**
 * Atomically allocates the next sequential product SKU inside a Prisma transaction.
 * - Initializes the counter from the highest existing `P-<digits>` SKU if missing.
 * - Uses PostgreSQL row-level atomic increment (`upsert` / `increment: 1`) so
 *   concurrent saves never receive the same SKU.
 * - Numbers are never reused even if products are deactivated.
 */
/**
 * Atomically reserves `count` sequential product SKUs in a single counter update.
 * Used by bulk import so importing hundreds of products makes 1 counter query
 * instead of N queries (preventing interactive transaction timeouts).
 */
export async function reserveProductSkus(
  tx: Pick<Prisma.TransactionClient, "counter" | "product">,
  count: number,
): Promise<string[]> {
  if (count <= 0) return [];

  const existing = await tx.counter.findUnique({
    where: { key: PRODUCT_SKU_COUNTER_KEY },
    select: { value: true },
  });

  let endValue: number;
  if (existing) {
    const updated = await tx.counter.update({
      where: { key: PRODUCT_SKU_COUNTER_KEY },
      data: { value: { increment: count } },
      select: { value: true },
    });
    endValue = updated.value;
  } else {
    const products = await tx.product.findMany({
      where: { sku: { startsWith: "P-" } },
      select: { sku: true },
    });

    let maxNum = 0;
    for (const p of products) {
      const match = /^P-(\d+)$/i.exec(p.sku.trim());
      if (match) {
        const n = Number.parseInt(match[1], 10);
        if (Number.isFinite(n) && n > maxNum) {
          maxNum = n;
        }
      }
    }

    const upserted = await tx.counter.upsert({
      where: { key: PRODUCT_SKU_COUNTER_KEY },
      create: { key: PRODUCT_SKU_COUNTER_KEY, value: maxNum + count },
      update: { value: { increment: count } },
      select: { value: true },
    });
    endValue = upserted.value;
  }

  const startValue = endValue - count + 1;
  const skus: string[] = [];
  for (let n = startValue; n <= endValue; n++) {
    skus.push(formatProductSku(n));
  }
  return skus;
}

export async function nextProductSku(
  tx: Pick<Prisma.TransactionClient, "counter" | "product">,
): Promise<string> {
  const [sku] = await reserveProductSkus(tx, 1);
  return sku!;
}

export interface ProductListItem {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  categoryName: string;
  brandName: string | null;
  baseUnitNameBn: string;
  stockQty: string;
  minStock: string;
  stockDisplay: string;
  isLowStock: boolean;
  baseSalePrice: string | null;
  isActive: boolean;
}

export interface ListProductsParams {
  search?: string;
  categoryId?: string;
  brandId?: string;
  status?: "all" | "active" | "inactive";
  lowStock?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ListProductsResult {
  items: ProductListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listProducts(
  params: ListProductsParams,
  _role: Role,
): Promise<ListProductsResult> {
  void _role;
  const pageSize = params.pageSize ?? PRODUCTS_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);

  const andConditions: Prisma.ProductWhereInput[] = [];

  const search = params.search?.trim();
  let rankedSearchIds: string[] | null = null;
  if (search) {
    rankedSearchIds = await smartSearchProductIds(search, {
      activeOnly: params.status === "active",
      limit: 250,
    });
    if (rankedSearchIds.length === 0) {
      return {
        items: [],
        total: 0,
        page,
        pageSize,
        totalPages: 1,
      };
    }
    andConditions.push({ id: { in: rankedSearchIds } });
  }

  if (params.categoryId) {
    andConditions.push({
      OR: [
        { categoryId: params.categoryId },
        { category: { parentId: params.categoryId } },
      ],
    });
  }

  if (params.brandId) {
    andConditions.push({ brandId: params.brandId });
  }

  if (params.status === "active") {
    andConditions.push({ isActive: true });
  } else if (params.status === "inactive") {
    andConditions.push({ isActive: false });
  }

  if (params.lowStock) {
    andConditions.push({
      stockQty: { lte: db.product.fields.minStock },
    });
  }

  const where: Prisma.ProductWhereInput =
    andConditions.length > 0 ? { AND: andConditions } : {};

  const [total, rawRows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      select: {
        id: true,
        sku: true,
        barcode: true,
        name: true,
        nameBn: true,
        baseUnitId: true,
        stockQty: true,
        minStock: true,
        isActive: true,
        category: {
          select: {
            name: true,
            parent: { select: { name: true } },
          },
        },
        brand: { select: { name: true } },
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          select: {
            unitId: true,
            factor: true,
            salePrice: true,
            unit: { select: { id: true, nameBn: true, dimension: true } },
          },
        },
      },
      orderBy: [{ createdAt: "desc" }],
      skip: rankedSearchIds ? 0 : (page - 1) * pageSize,
      take: rankedSearchIds ? 250 : pageSize,
    }),
  ]);

  let rows = rawRows;
  if (rankedSearchIds) {
    const rankMap = new Map(rankedSearchIds.map((id, i) => [id, i]));
    rows = [...rawRows]
      .sort((a, b) => (rankMap.get(a.id) ?? 9999) - (rankMap.get(b.id) ?? 9999))
      .slice((page - 1) * pageSize, page * pageSize);
  }

  const items: ProductListItem[] = rows.map((p) => {
    const stockDec = toDec(p.stockQty);
    const minDec = toDec(p.minStock);
    const basePu = p.productUnits.find((pu) => pu.unitId === p.baseUnitId);
    const categoryName = p.category.parent
      ? `${p.category.parent.name} → ${p.category.name}`
      : p.category.name;

    return {
      id: p.id,
      sku: p.sku,
      barcode: p.barcode,
      name: p.name,
      nameBn: p.nameBn,
      categoryName,
      brandName: p.brand?.name ?? null,
      baseUnitNameBn: p.baseUnit.nameBn,
      stockQty: stockDec.toString(),
      minStock: minDec.toString(),
      stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
      isLowStock: stockDec.lte(minDec),
      baseSalePrice: basePu?.salePrice ? basePu.salePrice.toString() : null,
      isActive: p.isActive,
    };
  });

  return {
    items,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

export interface ProductDetailUnit {
  id: string;
  unitId: string;
  unitName: string;
  unitNameBn: string;
  unitSymbol: string;
  dimension: UnitDimension;
  factor: string;
  salePrice: string | null;
  purchasePrice: string | null;
  isDefaultSale: boolean;
  isDefaultPurchase: boolean;
}

export interface ProductMovementItem {
  id: string;
  date: string;
  type: MovementType;
  qtyBase: string;
  costPerBase: string | null;
  balanceAfter: string;
  note: string | null;
  createdByName: string;
}

export interface ProductPriceHistoryItem {
  id: string;
  date: string;
  unitNameBn: string;
  oldPrice: string | null;
  newPrice: string | null;
  changedByName: string;
  sourceLabel: string;
  sourceHref: string | null;
}

export interface ProductDetail {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  nameBn: string | null;
  categoryId: string;
  categoryName: string;
  brandId: string | null;
  brandName: string | null;
  baseUnitId: string;
  baseUnitNameBn: string;
  baseUnitSymbol: string;
  stockQty: string;
  minStock: string;
  stockDisplay: string;
  isLowStock: boolean;
  avgCost: string | null;
  stockValue: string | null;
  isActive: boolean;
  hasStockMovements: boolean;
  units: ProductDetailUnit[];
  movements: ProductMovementItem[];
  priceHistory: ProductPriceHistoryItem[];
}

export async function getProductDetail(
  id: string,
  role: Role,
): Promise<ProductDetail | null> {
  const [product, priceAuditRows] = await Promise.all([
    db.product.findUnique({
      where: { id },
      include: {
        category: { include: { parent: { select: { name: true } } } },
        brand: { select: { id: true, name: true } },
        baseUnit: true,
        productUnits: {
          include: { unit: true },
          orderBy: [{ factor: "asc" }],
        },
        stockMovements: {
          include: { createdBy: { select: { name: true } } },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 50,
        },
        _count: { select: { stockMovements: true } },
      },
    }),
    db.auditLog.findMany({
      where: {
        entity: "Product",
        entityId: id,
        action: "বিক্রয় মূল্য পরিবর্তন",
      },
      select: {
        id: true,
        createdAt: true,
        before: true,
        after: true,
        user: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
  ]);

  if (!product) {
    return null;
  }

  const hideCost = role === "CASHIER";
  const stockDec = toDec(product.stockQty);
  const minDec = toDec(product.minStock);
  const avgCostDec = toDec(product.avgCost);
  const stockValueDec = round2(mul(stockDec, avgCostDec));

  const categoryName = product.category.parent
    ? `${product.category.parent.name} → ${product.category.name}`
    : product.category.name;

  // Ensure base unit is first
  const sortedUnits = [...product.productUnits].sort((a, b) => {
    if (a.unitId === product.baseUnitId) return -1;
    if (b.unitId === product.baseUnitId) return 1;
    return toDec(a.factor).comparedTo(toDec(b.factor));
  });

  return {
    id: product.id,
    sku: product.sku,
    barcode: product.barcode,
    name: product.name,
    nameBn: product.nameBn,
    categoryId: product.categoryId,
    categoryName,
    brandId: product.brandId,
    brandName: product.brand?.name ?? null,
    baseUnitId: product.baseUnitId,
    baseUnitNameBn: product.baseUnit.nameBn,
    baseUnitSymbol: product.baseUnit.symbol,
    stockQty: stockDec.toString(),
    minStock: minDec.toString(),
    stockDisplay: formatStock(
      product.stockQty,
      product.productUnits,
      product.baseUnit,
    ),
    isLowStock: stockDec.lte(minDec),
    avgCost: hideCost ? null : avgCostDec.toFixed(2),
    stockValue: hideCost ? null : stockValueDec.toFixed(2),
    isActive: product.isActive,
    hasStockMovements: product._count.stockMovements > 0,
    units: sortedUnits.map((pu) => ({
      id: pu.id,
      unitId: pu.unitId,
      unitName: pu.unit.name,
      unitNameBn: pu.unit.nameBn,
      unitSymbol: pu.unit.symbol,
      dimension: pu.unit.dimension,
      factor: pu.factor.toString(),
      salePrice: pu.salePrice ? pu.salePrice.toFixed(2) : null,
      purchasePrice:
        hideCost || !pu.purchasePrice ? null : pu.purchasePrice.toFixed(2),
      isDefaultSale: pu.isDefaultSale,
      isDefaultPurchase: pu.isDefaultPurchase,
    })),
    movements: product.stockMovements.map((m) => ({
      id: m.id,
      date: m.date.toISOString(),
      type: m.type,
      qtyBase: m.qtyBase.toString(),
      costPerBase: hideCost ? null : m.costPerBase.toFixed(2),
      balanceAfter: m.balanceAfter.toString(),
      note: m.note,
      createdByName: m.createdBy.name,
    })),
    priceHistory: priceAuditRows.map((row) => {
      const beforeObj =
        row.before && typeof row.before === "object"
          ? (row.before as Record<string, unknown>)
          : {};
      const afterObj =
        row.after && typeof row.after === "object"
          ? (row.after as Record<string, unknown>)
          : {};
      const purchaseId =
        typeof afterObj.purchaseId === "string" ? afterObj.purchaseId : null;
      const invoiceNo =
        typeof afterObj.invoiceNo === "string" ? afterObj.invoiceNo : null;
      const sourceLabel =
        typeof afterObj.sourceLabel === "string"
          ? afterObj.sourceLabel
          : invoiceNo
            ? `ক্রয় ${invoiceNo}`
            : "প্রোডাক্ট ফর্ম";
      const unitNameBn =
        typeof afterObj.unitNameBn === "string"
          ? afterObj.unitNameBn
          : typeof beforeObj.unitNameBn === "string"
            ? beforeObj.unitNameBn
            : product.baseUnit.nameBn;
      const oldPrice =
        typeof beforeObj.salePrice === "string" ? beforeObj.salePrice : null;
      const newPrice =
        typeof afterObj.salePrice === "string" ? afterObj.salePrice : null;

      return {
        id: row.id,
        date: row.createdAt.toISOString(),
        unitNameBn,
        oldPrice,
        newPrice,
        changedByName: row.user.name,
        sourceLabel,
        sourceHref: purchaseId ? `/purchases/${purchaseId}` : null,
      };
    }),
  };
}

export async function createProduct(
  input: CreateProductInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string; sku: string; stockQty: string; avgCost: string }> {
  const barcode = input.barcode?.trim() || null;
  const brandId = input.brandId?.trim() || null;
  const minStock =
    input.minStock && input.minStock.trim() !== ""
      ? toDec(input.minStock.trim()).toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

  if (barcode) {
    const existingBarcode = await prismaClient.product.findUnique({
      where: { barcode },
      select: { id: true },
    });
    if (existingBarcode) {
      throw new Error("এই বারকোডটি অন্য প্রোডাক্টে ব্যবহৃত হচ্ছে");
    }
  }

  const unitIds = Array.from(
    new Set([
      input.baseUnitId,
      ...input.units.map((u) => u.unitId),
      ...(input.openingStock ? [input.openingStock.unitId] : []),
    ]),
  );

  const unitRecords = await prismaClient.unit.findMany({
    where: { id: { in: unitIds } },
  });
  const unitsMap = new Map<string, UnitMeta>(
    unitRecords.map((u) => [u.id, u]),
  );

  const baseUnit = unitsMap.get(input.baseUnitId);
  if (!baseUnit) {
    throw new Error("বেস ইউনিট পাওয়া যায়নি");
  }

  const resolvedUnits = resolveProductUnits(baseUnit, input.units, unitsMap);

  let initialQtyBase = new Decimal(0);
  let initialAvgCost = new Decimal(0);
  let hasOpening = false;

  if (input.hasOpeningStock && input.openingStock) {
    const openingRow = resolvedUnits.find(
      (u) => u.unitId === input.openingStock!.unitId,
    );
    const openingUnit = unitsMap.get(input.openingStock.unitId);
    if (!openingRow || !openingUnit) {
      throw new Error(
        "শুরুর স্টকের ইউনিট অবশ্যই প্রোডাক্টের ইউনিট তালিকায় থাকতে হবে",
      );
    }

    const computed = computeOpeningStock({
      qty: input.openingStock.qty,
      unit: openingUnit,
      factor: openingRow.factor,
      costPerUnit: input.openingStock.costPerUnit,
    });
    initialQtyBase = computed.qtyBase;
    initialAvgCost = computed.costPerBase;
    hasOpening = true;
  }

  const created = await prismaClient.$transaction(async (tx) => {
    const sku = await nextProductSku(tx);

    const product = await tx.product.create({
      data: {
        sku,
        barcode,
        name: input.name.trim(),
        nameBn: input.nameBn?.trim() || null,
        categoryId: input.categoryId,
        brandId,
        baseUnitId: input.baseUnitId,
        stockQty: initialQtyBase.toFixed(3),
        avgCost: initialAvgCost.toFixed(2),
        minStock: minStock.toFixed(3),
        isActive: true,
      },
    });

    await tx.productUnit.createMany({
      data: resolvedUnits.map((u) => ({
        productId: product.id,
        unitId: u.unitId,
        factor: u.factor.toFixed(6),
        salePrice: u.salePrice ? u.salePrice.toFixed(2) : null,
        purchasePrice: u.purchasePrice ? u.purchasePrice.toFixed(2) : null,
        isDefaultSale: u.isDefaultSale,
        isDefaultPurchase: u.isDefaultPurchase,
      })),
    });

    if (hasOpening) {
      await tx.stockMovement.create({
        data: {
          productId: product.id,
          date: dhakaNow(),
          type: "OPENING",
          qtyBase: initialQtyBase.toFixed(3),
          costPerBase: initialAvgCost.toFixed(2),
          balanceAfter: initialQtyBase.toFixed(3),
          refType: "OPENING",
          refId: product.id,
          note: "শুরুর স্টক",
          createdById: actorId,
        },
      });
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PRODUCT_CREATE",
      entity: "Product",
      entityId: product.id,
      after: {
        sku: product.sku,
        name: product.name,
        nameBn: product.nameBn,
        baseUnitId: product.baseUnitId,
        stockQty: initialQtyBase.toFixed(3),
        avgCost: initialAvgCost.toFixed(2),
      },
    });

    return product;
  });

  return {
    id: created.id,
    sku: created.sku,
    stockQty: initialQtyBase.toString(),
    avgCost: initialAvgCost.toFixed(2),
  };
}

export async function updateProduct(
  input: UpdateProductInput,
  actorId: string,
): Promise<void> {
  const existing = await db.product.findUnique({
    where: { id: input.id },
    include: {
      productUnits: true,
      _count: { select: { stockMovements: true } },
    },
  });

  if (!existing) {
    throw new Error("প্রোডাক্ট পাওয়া যায়নি");
  }

  if (
    input.baseUnitId !== existing.baseUnitId &&
    existing._count.stockMovements > 0
  ) {
    throw new Error("স্টক মুভমেন্ট থাকার পর বেস ইউনিট পরিবর্তন করা যাবে না");
  }

  const barcode = input.barcode?.trim() || null;
  const brandId = input.brandId?.trim() || null;
  const minStock =
    input.minStock && input.minStock.trim() !== ""
      ? toDec(input.minStock.trim()).toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
      : new Decimal(0);

  if (barcode && barcode !== existing.barcode) {
    const dupBarcode = await db.product.findUnique({
      where: { barcode },
      select: { id: true },
    });
    if (dupBarcode) {
      throw new Error("এই বারকোডটি অন্য প্রোডাক্টে ব্যবহৃত হচ্ছে");
    }
  }

  const unitIds = Array.from(
    new Set([input.baseUnitId, ...input.units.map((u) => u.unitId)]),
  );
  const unitRecords = await db.unit.findMany({
    where: { id: { in: unitIds } },
  });
  const unitsMap = new Map<string, UnitMeta>(
    unitRecords.map((u) => [u.id, u]),
  );

  const baseUnit = unitsMap.get(input.baseUnitId);
  if (!baseUnit) {
    throw new Error("বেস ইউনিট পাওয়া যায়নি");
  }

  const resolvedUnits = resolveProductUnits(baseUnit, input.units, unitsMap);
  const incomingUnitIds = new Set(resolvedUnits.map((u) => u.unitId));

  await db.$transaction(async (tx) => {
    const updated = await tx.product.update({
      where: { id: input.id },
      data: {
        barcode,
        name: input.name.trim(),
        nameBn: input.nameBn?.trim() || null,
        categoryId: input.categoryId,
        brandId,
        baseUnitId: input.baseUnitId,
        minStock: minStock.toFixed(3),
      },
    });

    const toDeleteIds = existing.productUnits
      .filter((pu) => !incomingUnitIds.has(pu.unitId))
      .map((pu) => pu.id);

    if (toDeleteIds.length > 0) {
      await tx.productUnit.deleteMany({
        where: { id: { in: toDeleteIds } },
      });
    }

    const existingUnitByUnitId = new Map(
      existing.productUnits.map((pu) => [pu.unitId, pu]),
    );
    const productDisplayName = updated.nameBn || updated.name;

    for (const u of resolvedUnits) {
      const prevPu = existingUnitByUnitId.get(u.unitId);
      const oldSale = prevPu?.salePrice
        ? round2(prevPu.salePrice).toFixed(2)
        : null;
      const newSale = u.salePrice ? round2(u.salePrice).toFixed(2) : null;

      await tx.productUnit.upsert({
        where: {
          productId_unitId: {
            productId: input.id,
            unitId: u.unitId,
          },
        },
        update: {
          factor: u.factor.toFixed(6),
          salePrice: newSale,
          purchasePrice: u.purchasePrice ? u.purchasePrice.toFixed(2) : null,
          isDefaultSale: u.isDefaultSale,
          isDefaultPurchase: u.isDefaultPurchase,
        },
        create: {
          productId: input.id,
          unitId: u.unitId,
          factor: u.factor.toFixed(6),
          salePrice: newSale,
          purchasePrice: u.purchasePrice ? u.purchasePrice.toFixed(2) : null,
          isDefaultSale: u.isDefaultSale,
          isDefaultPurchase: u.isDefaultPurchase,
        },
      });

      if (oldSale !== newSale && newSale !== null) {
        const unitMeta = unitsMap.get(u.unitId);
        await writeAuditLog(tx, {
          userId: actorId,
          action: "বিক্রয় মূল্য পরিবর্তন",
          entity: "Product",
          entityId: updated.id,
          before: {
            productId: updated.id,
            productName: productDisplayName,
            unitId: u.unitId,
            unitNameBn: unitMeta?.nameBn ?? "",
            salePrice: oldSale,
          },
          after: {
            productId: updated.id,
            productName: productDisplayName,
            unitId: u.unitId,
            unitNameBn: unitMeta?.nameBn ?? "",
            salePrice: newSale,
            source: "PRODUCT_FORM",
            sourceLabel: "প্রোডাক্ট ফর্ম",
          },
        });
      }
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "PRODUCT_UPDATE",
      entity: "Product",
      entityId: updated.id,
      before: {
        sku: existing.sku,
        name: existing.name,
        nameBn: existing.nameBn,
        categoryId: existing.categoryId,
        brandId: existing.brandId,
        baseUnitId: existing.baseUnitId,
        minStock: existing.minStock.toString(),
      },
      after: {
        sku: updated.sku,
        name: updated.name,
        nameBn: updated.nameBn,
        categoryId: updated.categoryId,
        brandId: updated.brandId,
        baseUnitId: updated.baseUnitId,
        minStock: updated.minStock.toString(),
      },
    });
  });
}

export async function toggleProductActive(
  id: string,
  isActive: boolean,
  actorId: string,
): Promise<void> {
  const existing = await db.product.findUnique({
    where: { id },
    select: { id: true, sku: true, name: true, isActive: true },
  });

  if (!existing) {
    throw new Error("প্রোডাক্ট পাওয়া যায়নি");
  }

  await db.$transaction(async (tx) => {
    await tx.product.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive ? "PRODUCT_ACTIVATE" : "PRODUCT_DEACTIVATE",
      entity: "Product",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

export interface DuplicateProductCandidate {
  id: string;
  sku: string;
  name: string;
  nameBn: string | null;
  categoryName: string;
  brandName: string | null;
  baseUnitNameBn: string;
  stockQty: string;
  isActive: boolean;
  saleCount: number;
  purchaseCount: number;
  movementCount: number;
  canDelete: boolean;
  blockedReason: string | null;
}

export interface DuplicateProductGroup {
  key: string;
  keeper: DuplicateProductCandidate;
  duplicates: DuplicateProductCandidate[];
}

export interface DuplicateProductsReport {
  totalProducts: number;
  groupCount: number;
  totalDuplicateRows: number;
  safeDeletableCount: number;
  unsafeCount: number;
  groups: DuplicateProductGroup[];
}

export interface CleanupDuplicatesResult {
  deletedCount: number;
  skippedCount: number;
  deletedSkus: string[];
}

function normalizeDupText(value: string | null | undefined): string {
  return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

function parseSkuNumber(sku: string): number {
  const m = /^P-(\d+)$/i.exec(sku.trim());
  if (!m) return Number.MAX_SAFE_INTEGER;
  const n = Number.parseInt(m[1], 10);
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

/**
 * Finds duplicate products sharing the exact same normalized English name + brand.
 * Picks the best original ("keeper") per group (most activity/stock, active, lowest SKU),
 * and marks duplicate rows as safe to delete ONLY when stockQty === 0 and they have
 * zero sales, zero purchases, and zero stock movements.
 */
export async function findDuplicateProducts(
  prismaClient: typeof db = db,
): Promise<DuplicateProductsReport> {
  const products = await prismaClient.product.findMany({
    select: {
      id: true,
      sku: true,
      name: true,
      nameBn: true,
      stockQty: true,
      isActive: true,
      createdAt: true,
      brand: { select: { name: true } },
      category: { select: { name: true } },
      baseUnit: { select: { nameBn: true } },
      _count: {
        select: {
          saleItems: true,
          purchaseItems: true,
          stockMovements: true,
        },
      },
    },
    orderBy: [{ createdAt: "asc" }, { sku: "asc" }],
  });

  const byKey = new Map<string, typeof products>();
  for (const p of products) {
    const key = `${normalizeDupText(p.name)}||${normalizeDupText(p.brand?.name)}`;
    const bucket = byKey.get(key) ?? [];
    bucket.push(p);
    byKey.set(key, bucket);
  }

  const groups: DuplicateProductGroup[] = [];
  let totalDuplicateRows = 0;
  let safeDeletableCount = 0;
  let unsafeCount = 0;

  const toCandidate = (
    p: (typeof products)[number],
    isKeeper: boolean,
  ): DuplicateProductCandidate => {
    const stockDec = toDec(p.stockQty);
    const hasStock = !stockDec.isZero();
    const saleCount = p._count.saleItems;
    const purchaseCount = p._count.purchaseItems;
    const movementCount = p._count.stockMovements;
    const canDelete =
      !isKeeper &&
      !hasStock &&
      saleCount === 0 &&
      purchaseCount === 0 &&
      movementCount === 0;

    let blockedReason: string | null = null;
    if (!isKeeper && !canDelete) {
      const reasons: string[] = [];
      if (hasStock) reasons.push("স্টক আছে");
      if (saleCount > 0) reasons.push("বিক্রয় আছে");
      if (purchaseCount > 0) reasons.push("ক্রয় আছে");
      if (movementCount > 0 && !hasStock && saleCount === 0 && purchaseCount === 0) {
        reasons.push("স্টক হিস্টরি আছে");
      }
      blockedReason =
        reasons.length > 0
          ? `${reasons.join(", ")} — ডিলিট করা যাবে না, নিষ্ক্রিয় করুন`
          : "লেনদেন আছে — ডিলিট করা যাবে না";
    }

    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      nameBn: p.nameBn,
      categoryName: p.category.name,
      brandName: p.brand?.name ?? null,
      baseUnitNameBn: p.baseUnit.nameBn,
      stockQty: stockDec.toDecimalPlaces(3).toString(),
      isActive: p.isActive,
      saleCount,
      purchaseCount,
      movementCount,
      canDelete,
      blockedReason,
    };
  };

  for (const [key, list] of byKey.entries()) {
    if (list.length <= 1) continue;

    const sorted = [...list].sort((a, b) => {
      const aActivity =
        a._count.saleItems +
        a._count.purchaseItems +
        a._count.stockMovements +
        (toDec(a.stockQty).isZero() ? 0 : 1);
      const bActivity =
        b._count.saleItems +
        b._count.purchaseItems +
        b._count.stockMovements +
        (toDec(b.stockQty).isZero() ? 0 : 1);
      if (bActivity !== aActivity) return bActivity - aActivity;
      if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
      const numDiff = parseSkuNumber(a.sku) - parseSkuNumber(b.sku);
      if (numDiff !== 0) return numDiff;
      return a.createdAt.getTime() - b.createdAt.getTime();
    });

    const keeper = toCandidate(sorted[0]!, true);
    const duplicates = sorted.slice(1).map((d) => toCandidate(d, false));

    totalDuplicateRows += duplicates.length;
    for (const d of duplicates) {
      if (d.canDelete) safeDeletableCount += 1;
      else unsafeCount += 1;
    }

    groups.push({ key, keeper, duplicates });
  }

  groups.sort((a, b) =>
    (a.keeper.nameBn || a.keeper.name).localeCompare(
      b.keeper.nameBn || b.keeper.name,
      "bn",
    ),
  );

  return {
    totalProducts: products.length,
    groupCount: groups.length,
    totalDuplicateRows,
    safeDeletableCount,
    unsafeCount,
    groups,
  };
}

/**
 * Permanently deletes selected duplicate products inside a single transaction.
 * Re-verifies inside the transaction that each deleted product:
 *  1. has zero stockQty, zero saleItems, zero purchaseItems, zero stockMovements;
 *  2. still has at least one remaining copy with the same normalized name + brand
 *     (so the last original product can NEVER be deleted).
 */
export async function cleanupDuplicateProducts(
  productIds: readonly string[],
  actorId: string,
  prismaClient: typeof db = db,
): Promise<CleanupDuplicatesResult> {
  const uniqueIds = Array.from(
    new Set(productIds.map((id) => id.trim()).filter(Boolean)),
  );
  if (uniqueIds.length === 0) {
    throw new Error("ডিলিট করার জন্য কমপক্ষে একটি ডুপ্লিকেট প্রোডাক্ট নির্বাচন করুন");
  }

  return prismaClient.$transaction(
    async (tx) => {
      const requested = await tx.product.findMany({
        where: {
          id: { in: uniqueIds },
          saleItems: { none: {} },
          purchaseItems: { none: {} },
          stockMovements: { none: {} },
        },
        select: {
          id: true,
          sku: true,
          name: true,
          stockQty: true,
          brand: { select: { name: true } },
        },
      });

      // Keep only zero-stock rows (using decimal.js), highest SKU number first
      // so if multiple copies are submitted, newer duplicates are deleted and the oldest SKU is preserved.
      const zeroStockCandidates = requested
        .filter((p) => toDec(p.stockQty).isZero())
        .sort((a, b) => parseSkuNumber(b.sku) - parseSkuNumber(a.sku));

      if (zeroStockCandidates.length === 0) {
        return {
          deletedCount: 0,
          skippedCount: uniqueIds.length,
          deletedSkus: [],
        };
      }

      // Verify at least one copy per (name + brand) key remains after deletion
      const allProducts = await tx.product.findMany({
        select: {
          id: true,
          name: true,
          brand: { select: { name: true } },
        },
      });

      const keyCounts = new Map<string, number>();
      for (const p of allProducts) {
        const key = `${normalizeDupText(p.name)}||${normalizeDupText(p.brand?.name)}`;
        keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1);
      }

      const verified: Array<{ id: string; sku: string }> = [];
      for (const cand of zeroStockCandidates) {
        const key = `${normalizeDupText(cand.name)}||${normalizeDupText(cand.brand?.name)}`;
        const remaining = keyCounts.get(key) ?? 0;
        if (remaining > 1) {
          keyCounts.set(key, remaining - 1);
          verified.push({ id: cand.id, sku: cand.sku });
        }
      }

      if (verified.length === 0) {
        return {
          deletedCount: 0,
          skippedCount: uniqueIds.length,
          deletedSkus: [],
        };
      }

      const verifiedIds = verified.map((v) => v.id);
      await tx.productUnit.deleteMany({
        where: { productId: { in: verifiedIds } },
      });
      const deleted = await tx.product.deleteMany({
        where: { id: { in: verifiedIds } },
      });

      await writeAuditLog(tx, {
        userId: actorId,
        action: "CLEANUP_DUPLICATE_PRODUCTS",
        entity: "Product",
        entityId: `cleanup-${Date.now()}`,
        after: {
          deletedCount: deleted.count,
          deletedSkus: verified.map((v) => v.sku),
        },
      });

      return {
        deletedCount: deleted.count,
        skippedCount: uniqueIds.length - deleted.count,
        deletedSkus: verified.map((v) => v.sku),
      };
    },
    { maxWait: 20_000, timeout: 120_000 },
  );
}
