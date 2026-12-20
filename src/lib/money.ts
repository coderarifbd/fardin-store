import Decimal from "decimal.js";

export type DecimalInput = Decimal.Value | { toString(): string };

const BANGLA_DIGITS = ["০", "১", "২", "৩", "৪", "৫", "৬", "৭", "৮", "৯"] as const;

export function toBanglaDigits(value: string): string {
  return value.replace(/\d/g, (digit) => BANGLA_DIGITS[Number(digit)] ?? digit);
}

export function toDec(value: DecimalInput): Decimal {
  if (value instanceof Decimal) {
    return value;
  }
  if (typeof value === "string" || typeof value === "number") {
    return new Decimal(value);
  }
  return new Decimal(value.toString());
}

export function add(a: DecimalInput, b: DecimalInput): Decimal {
  return toDec(a).plus(toDec(b));
}

export function sub(a: DecimalInput, b: DecimalInput): Decimal {
  return toDec(a).minus(toDec(b));
}

export function mul(a: DecimalInput, b: DecimalInput): Decimal {
  return toDec(a).times(toDec(b));
}

export function div(a: DecimalInput, b: DecimalInput): Decimal {
  const divisor = toDec(b);
  if (divisor.isZero()) {
    throw new Error("শূন্য দিয়ে ভাগ করা যাবে না");
  }
  return toDec(a).dividedBy(divisor);
}

export function round2(value: DecimalInput): Decimal {
  return toDec(value).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
}

export function sum(values: readonly DecimalInput[]): Decimal {
  return values.reduce<Decimal>((acc, value) => acc.plus(toDec(value)), new Decimal(0));
}

export function isZero(value: DecimalInput): boolean {
  return toDec(value).isZero();
}

function groupIndianInteger(intPart: string): string {
  if (intPart.length <= 3) {
    return intPart;
  }
  const lastThree = intPart.slice(-3);
  const rest = intPart.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ",");
  return `${groupedRest},${lastThree}`;
}

export function formatBDT(value: DecimalInput): string {
  const rounded = round2(value);
  const isNegative = rounded.isNegative() && !rounded.isZero();
  const [intPart, decPart] = rounded.abs().toFixed(2).split(".");
  const formatted = `${groupIndianInteger(intPart)}.${decPart}`;
  return isNegative ? `-৳ ${formatted}` : `৳ ${formatted}`;
}

export function formatBDTBn(value: DecimalInput): string {
  return toBanglaDigits(formatBDT(value));
}
