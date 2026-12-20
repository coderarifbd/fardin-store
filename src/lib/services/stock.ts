import Decimal from "decimal.js";
import type { MovementType, Prisma, Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dhakaNow } from "@/lib/dates";
import { add, mul, round2, sub, toDec } from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import { smartSearchProductIds } from "@/lib/services/product-search";
import { formatStock, toBase, validateQty } from "@/lib/units-core";
import type { StockAdjustmentInput } from "@/lib/validations/stock";

export const STOCK_PAGE_SIZE = 25;

export const MOVEMENT_TYPE_LABELS_BN: Record<MovementType, string> = {
  OPENING: "শুরুর স্টক",
  PURCHASE: "ক্রয়",
  SALE: "বিক্রয়",
  SALE_RETURN: "বিক্রয় ফেরত",
  PURCHASE_RETURN: "ক্রয় ফেরত",
  ADJUSTMENT: "সমন্বয়",
  DAMAGE: "নষ্ট",
};

// ---------------------------------------------------------------------------
// Stock Adjustment & Damage
// ---------------------------------------------------------------------------

export interface StockAdjustmentResult {
  movementId: string;
  productId: string;
  type: "ADJUSTMENT" | "DAMAGE";
  signedQtyBase: string;
  balanceAfter: string;
  costPerBase: string;
  lossValue: string | null;
}

export async function createStockAdjustment(
  input: StockAdjustmentInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<StockAdjustmentResult> {
  const note = input.note.trim();
  if (!note) {
    throw new Error("বিস্তারিত কারণ (নোট) লেখা বাধ্যতামূলক");
  }
  if (input.reason === "DAMAGE" && input.direction === "IN") {
    throw new Error("নষ্ট/হারানো এন্ট্রি শুধুমাত্র স্টক কমানোর (−) জন্য প্রযোজ্য");
  }

  const now = dhakaNow();

  return prismaClient.$transaction(async (tx) => {
    const product = await tx.product.findUnique({
      where: { id: input.productId },
      include: {
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          include: {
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
        },
      },
    });

    if (!product || !product.isActive) {
      throw new Error("প্রোডাক্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const pu = product.productUnits.find((u) => u.unitId === input.unitId);
    if (!pu) {
      throw new Error(
        `"${product.nameBn || product.name}" প্রোডাক্টের জন্য এই ইউনিট নির্ধারিত নেই`,
      );
    }

    const qty = validateQty(input.qty, pu.unit);
    const qtyBase = toBase(qty, pu.factor).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );
    const signedQtyBase =
      input.direction === "IN" ? qtyBase : qtyBase.negated();

    const curStock = toDec(product.stockQty);
    const nextStock = add(curStock, signedQtyBase).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );

    if (nextStock.lt(0)) {
      const availableDisplay = formatStock(
        curStock,
        product.productUnits,
        product.baseUnit,
      );
      throw new Error(
        `"${product.nameBn || product.name}" এর স্টক শূন্যের নিচে যেতে পারবে না (বর্তমান স্টক: ${availableDisplay})`,
      );
    }

    const costPerBase = round2(product.avgCost);
    const lossValue =
      input.reason === "DAMAGE"
        ? round2(mul(qtyBase, costPerBase))
        : null;

    await tx.product.update({
      where: { id: product.id },
      data: {
        stockQty: nextStock.toFixed(3),
      },
    });

    const movement = await tx.stockMovement.create({
      data: {
        productId: product.id,
        date: now,
        type: input.reason,
        qtyBase: signedQtyBase.toFixed(3),
        costPerBase: costPerBase.toFixed(2),
        lossValue: lossValue ? lossValue.toFixed(2) : null,
        balanceAfter: nextStock.toFixed(3),
        refType: input.reason,
        refId: null,
        note,
        createdById: actorId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action:
        input.reason === "DAMAGE" ? "STOCK_DAMAGE" : "STOCK_ADJUSTMENT",
      entity: "Product",
      entityId: product.id,
      before: { stockQty: curStock.toFixed(3), avgCost: costPerBase.toFixed(2) },
      after: {
        movementId: movement.id,
        type: input.reason,
        direction: input.direction,
        qty: qty.toString(),
        unitId: pu.unitId,
        signedQtyBase: signedQtyBase.toFixed(3),
        stockQty: nextStock.toFixed(3),
        costPerBase: costPerBase.toFixed(2),
        lossValue: lossValue ? lossValue.toFixed(2) : null,
        note,
      },
    });

    return {
      movementId: movement.id,
      productId: product.id,
      type: input.reason,
      signedQtyBase: signedQtyBase.toFixed(3),
      balanceAfter: nextStock.toFixed(3),
      costPerBase: costPerBase.toFixed(2),
      lossValue: lossValue ? lossValue.toFixed(2) : null,
    };
  });
}

// ---------------------------------------------------------------------------
// Stock Reconciliation (OWNER)
// ---------------------------------------------------------------------------

export interface StockMismatchRow {
  productId: string;
  sku: string;
  name: string;
  nameBn: string | null;
  baseUnitNameBn: string;
  cachedQty: string;
  movementsSum: string;
  diff: string;
}

export interface StockReconciliationResult {
  totalChecked: number;
  mismatchCount: number;
  mismatches: StockMismatchRow[];
}

export async function reconcileStock(
  prismaClient: typeof db = db,
): Promise<StockReconciliationResult> {
  const [products, movementSums] = await Promise.all([
    prismaClient.product.findMany({
      select: {
        id: true,
        sku: true,
        name: true,
        nameBn: true,
        stockQty: true,
        baseUnit: { select: { nameBn: true } },
      },
      orderBy: { sku: "asc" },
    }),
    prismaClient.stockMovement.groupBy({
      by: ["productId"],
      _sum: { qtyBase: true },
    }),
  ]);

  const sumByProduct = new Map<string, Decimal>(
    movementSums.map((g) => [
      g.productId,
      toDec(g._sum.qtyBase ?? 0).toDecimalPlaces(3, Decimal.ROUND_HALF_UP),
    ]),
  );

  const mismatches: StockMismatchRow[] = [];

  for (const p of products) {
    const cached = toDec(p.stockQty).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
    const expected = sumByProduct.get(p.id) ?? new Decimal(0);
    const diff = sub(cached, expected).toDecimalPlaces(3, Decimal.ROUND_HALF_UP);

    if (!diff.isZero()) {
      mismatches.push({
        productId: p.id,
        sku: p.sku,
        name: p.name,
        nameBn: p.nameBn,
        baseUnitNameBn: p.baseUnit.nameBn,
        cachedQty: cached.toFixed(3),
        movementsSum: expected.toFixed(3),
        diff: diff.toFixed(3),
      });
    }
  }

  return {
    totalChecked: products.length,
    mismatchCount: mismatches.length,
    mismatches,
  };
}

// ---------------------------------------------------------------------------
// Queries for /stock, /stock/adjust, and /stock/[id]
// ---------------------------------------------------------------------------

export interface StockListItem {
  id: string;
  sku: string;
  name: string;
  nameBn: string | null;
  categoryName: string;
  baseUnitNameBn: string;
  stockQty: string;
  minStock: string;
  stockDisplay: string;
  avgCost: string | null;
  stockValue: string | null;
  isLowStock: boolean;
  isZeroStock: boolean;
}

export interface ListStockResult {
  items: StockListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  totalStockValue: string | null;
}

export async function listStock(
  params: {
    search?: string;
    categoryId?: string;
    lowStock?: boolean;
    zeroStock?: boolean;
    page?: number;
    pageSize?: number;
  },
  actorRole: Role,
): Promise<ListStockResult> {
  const canSeeCost = actorRole !== "CASHIER";
  const pageSize = params.pageSize ?? STOCK_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);

  const andConditions: Prisma.ProductWhereInput[] = [{ isActive: true }];

  if (params.categoryId) {
    andConditions.push({
      OR: [
        { categoryId: params.categoryId },
        { category: { parentId: params.categoryId } },
      ],
    });
  }

  if (params.zeroStock) {
    andConditions.push({ stockQty: { lte: 0 } });
  }

  if (params.lowStock) {
    andConditions.push({
      stockQty: { lte: db.product.fields.minStock },
    });
  }

  const search = params.search?.trim();
  let rankedSearchIds: string[] | null = null;
  if (search) {
    rankedSearchIds = await smartSearchProductIds(search, {
      activeOnly: true,
      limit: 250,
    });
    if (rankedSearchIds.length === 0) {
      return {
        items: [],
        totalCount: 0,
        page,
        pageSize,
        totalPages: 1,
        totalStockValue: canSeeCost ? "0.00" : null,
      };
    }
    andConditions.push({ id: { in: rankedSearchIds } });
  }

  const where: Prisma.ProductWhereInput = { AND: andConditions };

  // Server-side pagination + lean valuation scan in parallel
  const [totalCount, rawPageRows, valueRows] = await Promise.all([
    db.product.count({ where }),
    db.product.findMany({
      where,
      select: {
        id: true,
        sku: true,
        name: true,
        nameBn: true,
        stockQty: true,
        minStock: true,
        avgCost: true,
        category: { select: { name: true } },
        baseUnit: { select: { id: true, nameBn: true, dimension: true } },
        productUnits: {
          select: {
            unitId: true,
            factor: true,
            unit: { select: { id: true, nameBn: true, dimension: true } },
          },
        },
      },
      orderBy: [{ name: "asc" }],
      skip: rankedSearchIds ? 0 : (page - 1) * pageSize,
      take: rankedSearchIds ? 250 : pageSize,
    }),
    canSeeCost
      ? db.product.findMany({
          where,
          select: { stockQty: true, avgCost: true },
        })
      : Promise.resolve([]),
  ]);

  let pageRows = rawPageRows;
  if (rankedSearchIds) {
    const rankMap = new Map(rankedSearchIds.map((id, i) => [id, i]));
    pageRows = [...rawPageRows]
      .sort((a, b) => (rankMap.get(a.id) ?? 9999) - (rankMap.get(b.id) ?? 9999))
      .slice((page - 1) * pageSize, page * pageSize);
  }

  let totalValue = new Decimal(0);
  if (canSeeCost) {
    for (const p of valueRows) {
      totalValue = add(totalValue, round2(mul(p.stockQty, p.avgCost)));
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  return {
    items: pageRows.map((p) => {
      const stockDec = toDec(p.stockQty);
      const minDec = toDec(p.minStock);
      const valueDec = round2(mul(stockDec, p.avgCost));

      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        nameBn: p.nameBn,
        categoryName: p.category.name,
        baseUnitNameBn: p.baseUnit.nameBn,
        stockQty: stockDec.toString(),
        minStock: minDec.toString(),
        stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
        avgCost: canSeeCost ? round2(p.avgCost).toFixed(2) : null,
        stockValue: canSeeCost ? valueDec.toFixed(2) : null,
        isLowStock: stockDec.lte(minDec),
        isZeroStock: stockDec.lte(0),
      };
    }),
    totalCount,
    page,
    pageSize,
    totalPages,
    totalStockValue: canSeeCost ? round2(totalValue).toFixed(2) : null,
  };
}

export interface StockAdjustProductOption {
  id: string;
  sku: string;
  name: string;
  nameBn: string | null;
  baseUnitId: string;
  baseUnitNameBn: string;
  stockQty: string;
  stockDisplay: string;
  avgCost: string;
  units: Array<{
    unitId: string;
    name: string;
    nameBn: string;
    factor: string;
    allowFraction: boolean;
  }>;
}

export async function getStockAdjustOptions(): Promise<
  StockAdjustProductOption[]
> {
  const products = await db.product.findMany({
    where: { isActive: true },
    include: {
      baseUnit: { select: { id: true, nameBn: true, dimension: true } },
      productUnits: {
        include: {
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
    orderBy: { name: "asc" },
  });

  return products.map((p) => ({
    id: p.id,
    sku: p.sku,
    name: p.name,
    nameBn: p.nameBn,
    baseUnitId: p.baseUnitId,
    baseUnitNameBn: p.baseUnit.nameBn,
    stockQty: toDec(p.stockQty).toString(),
    stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
    avgCost: round2(p.avgCost).toFixed(2),
    units: p.productUnits.map((pu) => ({
      unitId: pu.unitId,
      name: pu.unit.name,
      nameBn: pu.unit.nameBn,
      factor: toDec(pu.factor).toString(),
      allowFraction: pu.unit.allowFraction,
    })),
  }));
}

export interface ProductMovementLedgerRow {
  id: string;
  date: string;
  type: MovementType;
  typeLabelBn: string;
  qtyBase: string;
  qtyDisplay: string;
  isPositive: boolean;
  balanceAfter: string;
  balanceDisplay: string;
  costPerBase: string | null;
  lossValue: string | null;
  refLabel: string | null;
  refHref: string | null;
  note: string | null;
  createdByName: string;
}

export interface ProductStockHistoryData {
  productId: string;
  sku: string;
  name: string;
  nameBn: string | null;
  baseUnitNameBn: string;
  stockQty: string;
  stockDisplay: string;
  avgCost: string | null;
  stockValue: string | null;
  movements: ProductMovementLedgerRow[];
}

export async function getProductStockHistory(
  productId: string,
  actorRole: Role,
): Promise<ProductStockHistoryData | null> {
  const canSeeCost = actorRole !== "CASHIER";

  const product = await db.product.findUnique({
    where: { id: productId },
    include: {
      baseUnit: { select: { id: true, nameBn: true, dimension: true } },
      productUnits: {
        include: {
          unit: { select: { id: true, nameBn: true, dimension: true } },
        },
      },
      stockMovements: {
        include: {
          createdBy: { select: { name: true } },
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: 200,
      },
    },
  });

  if (!product) return null;

  // Batch-resolve reference invoice numbers & links
  const saleIds = new Set<string>();
  const purchaseIds = new Set<string>();
  const saleReturnIds = new Set<string>();
  const purchaseReturnIds = new Set<string>();

  for (const m of product.stockMovements) {
    if (!m.refId) continue;
    if (
      m.refType === "SALE" ||
      m.refType === "SALE_CANCEL" ||
      m.refType === "SALE_AMEND" ||
      m.refType === "SALE_AMEND_REVERSAL"
    ) {
      saleIds.add(m.refId);
    } else if (
      m.refType === "PURCHASE" ||
      m.refType === "PURCHASE_CANCEL" ||
      m.refType === "PURCHASE_AMEND" ||
      m.refType === "PURCHASE_AMEND_REVERSAL"
    ) {
      purchaseIds.add(m.refId);
    } else if (m.refType === "SALE_RETURN") {
      saleReturnIds.add(m.refId);
    } else if (m.refType === "PURCHASE_RETURN") {
      purchaseReturnIds.add(m.refId);
    }
  }

  const [sales, purchases, saleReturns, purchaseReturns] = await Promise.all([
    saleIds.size > 0
      ? db.sale.findMany({
          where: { id: { in: Array.from(saleIds) } },
          select: { id: true, invoiceNo: true },
        })
      : [],
    purchaseIds.size > 0
      ? db.purchase.findMany({
          where: { id: { in: Array.from(purchaseIds) } },
          select: { id: true, invoiceNo: true },
        })
      : [],
    saleReturnIds.size > 0
      ? db.saleReturn.findMany({
          where: { id: { in: Array.from(saleReturnIds) } },
          select: {
            id: true,
            saleId: true,
            sale: { select: { invoiceNo: true } },
          },
        })
      : [],
    purchaseReturnIds.size > 0
      ? db.purchaseReturn.findMany({
          where: { id: { in: Array.from(purchaseReturnIds) } },
          select: {
            id: true,
            purchaseId: true,
            purchase: { select: { invoiceNo: true } },
          },
        })
      : [],
  ]);

  const saleMap = new Map(sales.map((s) => [s.id, s.invoiceNo]));
  const purchaseMap = new Map(purchases.map((p) => [p.id, p.invoiceNo]));
  const saleReturnMap = new Map(
    saleReturns.map((r) => [
      r.id,
      { saleId: r.saleId, invoiceNo: r.sale.invoiceNo },
    ]),
  );
  const purchaseReturnMap = new Map(
    purchaseReturns.map((r) => [
      r.id,
      { purchaseId: r.purchaseId, invoiceNo: r.purchase.invoiceNo },
    ]),
  );

  const movements: ProductMovementLedgerRow[] = product.stockMovements.map(
    (m) => {
      const qtyDec = toDec(m.qtyBase);
      const isPositive = qtyDec.gte(0);
      const absQty = qtyDec.abs();
      const readableAbs = formatStock(
        absQty,
        product.productUnits,
        product.baseUnit,
      );
      const qtyDisplay = `${isPositive ? "+" : "−"}${readableAbs}`;
      const balanceDisplay = formatStock(
        m.balanceAfter,
        product.productUnits,
        product.baseUnit,
      );

      let refLabel: string | null = null;
      let refHref: string | null = null;

      if (m.refId) {
        if (
          m.refType === "SALE" ||
          m.refType === "SALE_CANCEL" ||
          m.refType === "SALE_AMEND" ||
          m.refType === "SALE_AMEND_REVERSAL"
        ) {
          const inv = saleMap.get(m.refId);
          if (inv) {
            refLabel = inv;
            refHref = `/sales/${m.refId}`;
          }
        } else if (
          m.refType === "PURCHASE" ||
          m.refType === "PURCHASE_CANCEL" ||
          m.refType === "PURCHASE_AMEND" ||
          m.refType === "PURCHASE_AMEND_REVERSAL"
        ) {
          const inv = purchaseMap.get(m.refId);
          if (inv) {
            refLabel = inv;
            refHref = `/purchases/${m.refId}`;
          }
        } else if (m.refType === "SALE_RETURN") {
          const sr = saleReturnMap.get(m.refId);
          if (sr) {
            refLabel = `ফেরত (${sr.invoiceNo})`;
            refHref = `/sales/${sr.saleId}`;
          }
        } else if (m.refType === "PURCHASE_RETURN") {
          const pr = purchaseReturnMap.get(m.refId);
          if (pr) {
            refLabel = `ফেরত (${pr.invoiceNo})`;
            refHref = `/purchases/${pr.purchaseId}`;
          }
        }
      }

      const isAmend =
        m.refType === "SALE_AMEND" ||
        m.refType === "SALE_AMEND_REVERSAL" ||
        m.refType === "PURCHASE_AMEND" ||
        m.refType === "PURCHASE_AMEND_REVERSAL";
      const typeLabelBn = isAmend
        ? m.refType?.endsWith("REVERSAL")
          ? "সংশোধন (রিভার্স)"
          : "সংশোধন"
        : MOVEMENT_TYPE_LABELS_BN[m.type];

      return {
        id: m.id,
        date: m.date.toISOString(),
        type: m.type,
        typeLabelBn,
        qtyBase: qtyDec.toString(),
        qtyDisplay,
        isPositive,
        balanceAfter: toDec(m.balanceAfter).toString(),
        balanceDisplay,
        costPerBase: canSeeCost ? round2(m.costPerBase).toFixed(2) : null,
        lossValue:
          canSeeCost && m.lossValue !== null
            ? round2(m.lossValue).toFixed(2)
            : null,
        refLabel,
        refHref,
        note: m.note,
        createdByName: m.createdBy.name,
      };
    },
  );

  const stockValue = canSeeCost
    ? round2(mul(product.stockQty, product.avgCost)).toFixed(2)
    : null;

  return {
    productId: product.id,
    sku: product.sku,
    name: product.name,
    nameBn: product.nameBn,
    baseUnitNameBn: product.baseUnit.nameBn,
    stockQty: toDec(product.stockQty).toString(),
    stockDisplay: formatStock(
      product.stockQty,
      product.productUnits,
      product.baseUnit,
    ),
    avgCost: canSeeCost ? round2(product.avgCost).toFixed(2) : null,
    stockValue,
    movements,
  };
}
