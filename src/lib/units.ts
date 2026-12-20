import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { div, mul, toBanglaDigits, toDec, type DecimalInput } from "@/lib/money";

export interface StandardUnitLike {
  id?: string;
  name?: string;
  nameBn?: string;
  dimension: string;
  toStandard: DecimalInput;
  isStandard?: boolean;
}

export interface QtyUnitLike {
  name?: string;
  nameBn?: string;
  allowFraction: boolean;
}

export interface ProductUnitLike {
  factor: DecimalInput;
  unit: {
    nameBn: string;
    dimension?: string;
    isStandard?: boolean;
  };
}

export function toBase(qty: DecimalInput, factor: DecimalInput): Decimal {
  return mul(qty, factor);
}

export function fromBase(qtyBase: DecimalInput, factor: DecimalInput): Decimal {
  return div(qtyBase, factor);
}

export function standardFactor(
  unit: StandardUnitLike,
  baseUnit: StandardUnitLike,
): Decimal {
  if (unit.id && baseUnit.id && unit.id === baseUnit.id) {
    return new Decimal(1);
  }
  if (unit.dimension !== baseUnit.dimension) {
    throw new Error("ভিন্ন মাত্রার ইউনিট রূপান্তর করা সম্ভব নয়");
  }
  if (
    unit.dimension === "PACK" ||
    unit.isStandard === false ||
    baseUnit.isStandard === false
  ) {
    throw new Error("প্যাক ইউনিটের জন্য স্ট্যান্ডার্ড রূপান্তর প্রযোজ্য নয়");
  }

  return div(unit.toStandard, baseUnit.toStandard).toDecimalPlaces(
    6,
    Decimal.ROUND_HALF_UP,
  );
}

export async function getFactor(
  productId: string,
  unitId: string,
): Promise<Decimal> {
  const [product, productUnit, unit] = await Promise.all([
    db.product.findUnique({
      where: { id: productId },
      include: { baseUnit: true },
    }),
    db.productUnit.findUnique({
      where: {
        productId_unitId: { productId, unitId },
      },
    }),
    db.unit.findUnique({
      where: { id: unitId },
    }),
  ]);

  if (!product) {
    throw new Error("পণ্য পাওয়া যায়নি");
  }
  if (!unit) {
    throw new Error("ইউনিট পাওয়া যায়নি");
  }

  if (productUnit) {
    return toDec(productUnit.factor);
  }

  if (unit.id === product.baseUnitId) {
    return new Decimal(1);
  }

  if (
    unit.isStandard &&
    product.baseUnit.isStandard &&
    unit.dimension === product.baseUnit.dimension
  ) {
    return standardFactor(unit, product.baseUnit);
  }

  throw new Error("এই পণ্যের জন্য নির্বাচিত ইউনিটের রূপান্তর মান নির্ধারিত নেই");
}

export function validateQty(qty: DecimalInput, unit: QtyUnitLike): Decimal {
  const value = toDec(qty);
  if (!value.isFinite() || value.lte(0)) {
    throw new Error("পরিমাণ অবশ্যই শূন্যের বেশি হতে হবে");
  }
  if (!unit.allowFraction && !value.isInteger()) {
    const label = unit.nameBn ?? unit.name ?? "এই";
    throw new Error(`${label} ইউনিটে ভগ্নাংশ পরিমাণ গ্রহণযোগ্য নয়`);
  }
  return value;
}

export function formatStock(
  qtyBase: DecimalInput,
  productUnits: readonly ProductUnitLike[],
  baseUnit?: { nameBn: string },
): string {
  const total = toDec(qtyBase);
  const isNegative = total.isNegative() && !total.isZero();
  let remaining = total.abs();

  const baseEntry = productUnits.find((pu) => toDec(pu.factor).eq(1));
  const baseNameBn = baseUnit?.nameBn ?? baseEntry?.unit.nameBn ?? "";

  if (remaining.isZero()) {
    const zeroStr = toBanglaDigits("0");
    return baseNameBn ? `${zeroStr} ${baseNameBn}` : zeroStr;
  }

  const packUnits = productUnits
    .filter((pu) => {
      const factor = toDec(pu.factor);
      const isPack =
        pu.unit.dimension === undefined || pu.unit.dimension === "PACK";
      return isPack && factor.gt(1);
    })
    .sort((a, b) => toDec(b.factor).comparedTo(toDec(a.factor)));

  const parts: string[] = [];

  for (const pu of packUnits) {
    const factor = toDec(pu.factor);
    const whole = remaining.dividedToIntegerBy(factor);
    if (whole.gte(1)) {
      parts.push(`${toBanglaDigits(whole.toFixed(0))} ${pu.unit.nameBn}`);
      remaining = remaining.minus(whole.times(factor));
    }
  }

  const remRounded = remaining.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
  if (remRounded.gt(0) || parts.length === 0) {
    const remStr = toBanglaDigits(remRounded.toString());
    parts.push(baseNameBn ? `${remStr} ${baseNameBn}` : remStr);
  }

  const formatted = parts.join(" + ");
  return isNegative ? `-${formatted}` : formatted;
}
