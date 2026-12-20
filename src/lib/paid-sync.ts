import Decimal from "decimal.js";
import { add, formatBDT, formatBDTBn, round2, sub } from "@/lib/money";

function safeDec(val: string): Decimal {
  if (!val || val.trim() === "") return new Decimal(0);
  try {
    const d = new Decimal(val.trim());
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export interface PaidSyncResult {
  paid: string;
  capped: boolean;
  cappedNote: string | null;
}

/**
 * Computes the next paid value when the grand total changes.
 * - When `paidEdited` is false: always auto-syncs paid = nextTotal.
 * - When `paidEdited` is true: keeps the user's manually typed paid value,
 *   EXCEPT if `nextTotal` drops below `prevTotal` AND `currentPaid > nextTotal`,
 *   in which case paid is capped at `nextTotal` with a Bangla note.
 */
export function syncPaidOnTotalChange(params: {
  paidEdited: boolean;
  currentPaid: string;
  prevTotal: string;
  nextTotal: string;
  banglaDigits?: boolean;
}): PaidSyncResult {
  const nextTotalDec = Decimal.max(0, round2(safeDec(params.nextTotal)));
  const prevTotalDec = Decimal.max(0, round2(safeDec(params.prevTotal)));

  if (!params.paidEdited) {
    return {
      paid: nextTotalDec.gt(0) ? nextTotalDec.toFixed(2) : "",
      capped: false,
      cappedNote: null,
    };
  }

  const currentPaidDec = round2(safeDec(params.currentPaid));
  if (nextTotalDec.lt(prevTotalDec) && currentPaidDec.gt(nextTotalDec)) {
    const formattedTotal = params.banglaDigits
      ? formatBDTBn(nextTotalDec)
      : formatBDT(nextTotalDec);
    return {
      paid: nextTotalDec.gt(0) ? nextTotalDec.toFixed(2) : "0.00",
      capped: true,
      cappedNote: `মোট বিল কমে যাওয়ায় পরিশোধের পরিমাণ ${formattedTotal}-এ সমন্বয় করা হয়েছে`,
    };
  }

  return {
    paid: params.currentPaid,
    capped: false,
    cappedNote: null,
  };
}

/**
 * Caps multi-row POS payments so their sum does not exceed `nextTotal`
 * when the grand total drops below the previously typed tendered amount.
 */
export function capPaymentRowsToTotal<T extends { amount: string }>(
  rows: readonly T[],
  nextTotal: Decimal,
): T[] {
  let excess = round2(
    sub(
      rows.reduce((acc, r) => add(acc, Decimal.max(0, safeDec(r.amount))), new Decimal(0)),
      nextTotal,
    ),
  );
  if (excess.lte(0)) return [...rows];

  const result = rows.map((r) => ({ ...r }));
  for (let i = result.length - 1; i >= 0 && excess.gt(0); i--) {
    const cur = Decimal.max(0, round2(safeDec(result[i]!.amount)));
    if (cur.lte(0)) continue;
    const deduct = Decimal.min(cur, excess);
    const remaining = round2(sub(cur, deduct));
    result[i] = {
      ...result[i]!,
      amount: remaining.gt(0) ? remaining.toFixed(2) : "0.00",
    };
    excess = round2(sub(excess, deduct));
  }
  return result;
}
