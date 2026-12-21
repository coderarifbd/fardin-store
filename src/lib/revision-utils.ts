import { formatBDTBn, toBanglaDigits } from "@/lib/money";

export interface RevisionLineSnapshot {
  productId: string;
  productName: string;
  unitId: string;
  unitNameBn: string;
  qty: string;
  unitPrice: string;
  discount?: string;
  lineTotal: string;
}

export interface RevisionPriceChange {
  productId: string;
  productName: string;
  unitId: string;
  unitNameBn: string;
  oldPrice: string | null;
  newPrice: string;
}

export interface RevisionSnapshotData {
  partyName: string;
  dateYmd: string;
  subtotal: string;
  discount: string;
  transportCost?: string;
  total: string;
  paid: string;
  due: string;
  note: string | null;
  payments?: Array<{ accountName: string; amount: string }>;
  priceChanges?: RevisionPriceChange[];
  lines: RevisionLineSnapshot[];
  changes: string[];
}

export interface RevisionHistoryEntry {
  id: string;
  version: number;
  reason: string;
  editedByName: string;
  editedAt: string;
  snapshot: RevisionSnapshotData;
}

export function buildRevisionChanges(params: {
  partyLabel: string;
  oldPartyName: string;
  newPartyName: string;
  oldDateYmd: string;
  newDateYmd: string;
  oldTotal: string;
  newTotal: string;
  oldDiscount: string;
  newDiscount: string;
  oldTransport?: string;
  newTransport?: string;
  oldPaid: string;
  newPaid: string;
  oldLines: RevisionLineSnapshot[];
  newLines: RevisionLineSnapshot[];
}): string[] {
  const changes: string[] = [];

  if (params.oldPartyName !== params.newPartyName) {
    changes.push(
      `${params.partyLabel}: ${params.oldPartyName} → ${params.newPartyName}`,
    );
  }
  if (params.oldDateYmd !== params.newDateYmd) {
    changes.push(
      `তারিখ: ${toBanglaDigits(params.oldDateYmd)} → ${toBanglaDigits(params.newDateYmd)}`,
    );
  }
  if (params.oldDiscount !== params.newDiscount) {
    changes.push(
      `ছাড়: ${formatBDTBn(params.oldDiscount)} → ${formatBDTBn(params.newDiscount)}`,
    );
  }
  if (
    params.oldTransport !== undefined &&
    params.newTransport !== undefined &&
    params.oldTransport !== params.newTransport
  ) {
    changes.push(
      `পরিবহন: ${formatBDTBn(params.oldTransport)} → ${formatBDTBn(params.newTransport)}`,
    );
  }
  if (params.oldTotal !== params.newTotal) {
    changes.push(
      `সর্বমোট: ${formatBDTBn(params.oldTotal)} → ${formatBDTBn(params.newTotal)}`,
    );
  }
  if (params.oldPaid !== params.newPaid) {
    changes.push(
      `পরিশোধ: ${formatBDTBn(params.oldPaid)} → ${formatBDTBn(params.newPaid)}`,
    );
  }

  const lineKey = (l: RevisionLineSnapshot) => `${l.productId}::${l.unitId}`;
  const oldMap = new Map(params.oldLines.map((l) => [lineKey(l), l]));
  const newMap = new Map(params.newLines.map((l) => [lineKey(l), l]));

  for (const [k, oldL] of oldMap.entries()) {
    const newL = newMap.get(k);
    if (!newL) {
      changes.push(
        `বাদ: ${oldL.productName} (${toBanglaDigits(oldL.qty)} ${oldL.unitNameBn})`,
      );
    } else if (
      oldL.qty !== newL.qty ||
      oldL.unitPrice !== newL.unitPrice ||
      (oldL.discount ?? "0.00") !== (newL.discount ?? "0.00")
    ) {
      changes.push(
        `পরিবর্তন: ${oldL.productName} (${toBanglaDigits(oldL.qty)} ${oldL.unitNameBn} × ${formatBDTBn(oldL.unitPrice)} → ${toBanglaDigits(newL.qty)} ${newL.unitNameBn} × ${formatBDTBn(newL.unitPrice)})`,
      );
    }
  }

  for (const [k, newL] of newMap.entries()) {
    if (!oldMap.has(k)) {
      changes.push(
        `যোগ: ${newL.productName} (${toBanglaDigits(newL.qty)} ${newL.unitNameBn} × ${formatBDTBn(newL.unitPrice)})`,
      );
    }
  }

  if (changes.length === 0) {
    changes.push("নোট বা পেমেন্ট অ্যাকাউন্ট আপডেট করা হয়েছে");
  }

  return changes;
}
