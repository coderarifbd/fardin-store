import Decimal from "decimal.js";
import { add, div, mul, round2, sub, toDec, type DecimalInput } from "@/lib/money";
import { toBase } from "@/lib/units-core";

export interface PurchaseLinePricingInput {
  qty: DecimalInput;
  factor: DecimalInput;
  unitPrice: DecimalInput;
}

export interface PurchaseLineLandedCost {
  lineTotal: Decimal;
  qtyBase: Decimal;
  netLineValue: Decimal;
  costPerBase: Decimal;
}

function safeDec(val: DecimalInput | null | undefined): Decimal {
  if (val === null || val === undefined) return new Decimal(0);
  const str = String(val).trim();
  if (!str) return new Decimal(0);
  try {
    const d = new Decimal(str);
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

/**
 * Computes per-line landed costPerBase using the exact same proportional
 * discount and transport cost allocation as computePurchaseLines().
 */
export function computePurchaseLinesLandedCost(params: {
  lines: readonly PurchaseLinePricingInput[];
  discount: DecimalInput;
  transportCost: DecimalInput;
}): PurchaseLineLandedCost[] {
  const discount = Decimal.max(0, round2(safeDec(params.discount)));
  const transportCost = Decimal.max(0, round2(safeDec(params.transportCost)));

  const prelim = params.lines.map((l) => {
    const qty = safeDec(l.qty);
    const factor = safeDec(l.factor);
    const unitPrice = safeDec(l.unitPrice);
    const valid = qty.gt(0) && factor.gt(0) && unitPrice.gte(0);
    const qtyBase = valid
      ? toBase(qty, factor).toDecimalPlaces(3, Decimal.ROUND_HALF_UP)
      : new Decimal(0);
    const lineTotal = valid ? round2(mul(qty, unitPrice)) : new Decimal(0);
    return { qtyBase, lineTotal };
  });

  const subtotal = round2(
    prelim.reduce((acc, l) => add(acc, l.lineTotal), new Decimal(0)),
  );
  const effectiveDiscount = Decimal.min(discount, subtotal);

  let allocatedDiscount = new Decimal(0);
  let allocatedTransport = new Decimal(0);

  return prelim.map((l, idx) => {
    const isLast = idx === prelim.length - 1;
    let discountShare = new Decimal(0);
    let transportShare = new Decimal(0);

    if (subtotal.gt(0)) {
      if (isLast) {
        discountShare = sub(effectiveDiscount, allocatedDiscount);
        transportShare = sub(transportCost, allocatedTransport);
      } else {
        const weight = div(l.lineTotal, subtotal);
        discountShare = round2(mul(effectiveDiscount, weight));
        transportShare = round2(mul(transportCost, weight));
        allocatedDiscount = add(allocatedDiscount, discountShare);
        allocatedTransport = add(allocatedTransport, transportShare);
      }
    } else if (isLast && transportCost.gt(0)) {
      transportShare = transportCost;
    }

    const netLineValue = round2(
      add(sub(l.lineTotal, discountShare), transportShare),
    );
    const costPerBase = l.qtyBase.gt(0)
      ? round2(div(netLineValue, l.qtyBase))
      : new Decimal(0);

    return {
      lineTotal: l.lineTotal,
      qtyBase: l.qtyBase,
      netLineValue,
      costPerBase,
    };
  });
}

/**
 * Landed cost for a specific unit of a product: costPerBase * factor (rounded to 2 decimals).
 */
export function computeUnitLandedCost(
  costPerBase: DecimalInput,
  factor: DecimalInput,
): Decimal {
  return round2(mul(toDec(costPerBase), toDec(factor)));
}

/**
 * Profit % over landed cost: ((salePrice - landedCost) / landedCost) * 100, rounded to 1 decimal.
 * Example: salePrice 22, landedCost 19.00 => 15.8%.
 */
export function computeProfitPctOverCost(
  salePrice: DecimalInput,
  landedCost: DecimalInput,
): Decimal | null {
  const cost = round2(safeDec(landedCost));
  if (cost.lte(0)) return null;
  const sale = round2(safeDec(salePrice));
  return mul(div(sub(sale, cost), cost), 100).toDecimalPlaces(
    1,
    Decimal.ROUND_HALF_UP,
  );
}

/**
 * Applies a quick markup % (+10%, +15%, +20%) on landedCost and rounds to:
 * - nearest ৳5 if resulting price > 500
 * - nearest ৳1 otherwise
 */
export function applyMarkupAndRound(
  landedCost: DecimalInput,
  markupPct: number,
): Decimal {
  const cost = round2(safeDec(landedCost));
  if (cost.lte(0)) return new Decimal(0);

  const multiplier = add(1, div(markupPct, 100));
  const raw = mul(cost, multiplier);

  if (raw.gt(500)) {
    return mul(
      div(raw, 5).toDecimalPlaces(0, Decimal.ROUND_HALF_UP),
      5,
    );
  }
  return raw.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
}
