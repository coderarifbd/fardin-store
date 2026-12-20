import Decimal from "decimal.js";
import type { PartyType, TxnCategory, TxnDirection } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { DateRange } from "@/lib/dates";
import { add, round2, sub, toDec, type DecimalInput } from "@/lib/money";

export interface RawLedgerEvent {
  id: string;
  date: Date;
  description: string;
  debit: DecimalInput;
  credit: DecimalInput;
  sortOrder?: number; // tie-breaker when timestamps match (e.g. invoice before payment)
}

export interface LedgerLine {
  id: string;
  date: string;
  description: string;
  debit: string;
  credit: string;
  runningBalance: string;
  isOpening?: boolean;
}

export interface PartyLedgerResult {
  openingBalance: string;
  rows: LedgerLine[];
  totalDebit: string;
  totalCredit: string;
  closingBalance: string;
}

/**
 * Pure ledger builder: merges an initial opening balance with chronological
 * debit/credit events for a given date range [start, end].
 *
 * Sign convention (both Customer receivable & Supplier payable):
 *   runningBalance = runningBalance + debit - credit
 *
 * - Events strictly before `range.start` roll into the opening line ("শুরুর বাকি").
 * - Events inside `[range.start, range.end]` appear in chronological order with
 *   a running balance after each line.
 */
export function buildLedger(
  initialOpeningBalance: DecimalInput,
  events: readonly RawLedgerEvent[],
  range: DateRange,
): PartyLedgerResult {
  const sorted = [...events].sort((a, b) => {
    const diff = a.date.getTime() - b.date.getTime();
    if (diff !== 0) return diff;
    return (a.sortOrder ?? 0) - (b.sortOrder ?? 0);
  });

  let openingForRange = round2(initialOpeningBalance);
  const inRange: RawLedgerEvent[] = [];

  for (const ev of sorted) {
    const t = ev.date.getTime();
    if (t < range.start.getTime()) {
      openingForRange = round2(sub(add(openingForRange, ev.debit), ev.credit));
    } else if (t <= range.end.getTime()) {
      inRange.push(ev);
    }
  }

  let running = openingForRange;
  let totalDebit = new Decimal(0);
  let totalCredit = new Decimal(0);

  const rows: LedgerLine[] = [
    {
      id: "opening",
      date: range.start.toISOString(),
      description: "শুরুর বাকি",
      debit: "0.00",
      credit: "0.00",
      runningBalance: openingForRange.toFixed(2),
      isOpening: true,
    },
  ];

  for (const ev of inRange) {
    const d = round2(ev.debit);
    const c = round2(ev.credit);
    totalDebit = add(totalDebit, d);
    totalCredit = add(totalCredit, c);
    running = round2(sub(add(running, d), c));

    rows.push({
      id: ev.id,
      date: ev.date.toISOString(),
      description: ev.description,
      debit: d.toFixed(2),
      credit: c.toFixed(2),
      runningBalance: running.toFixed(2),
    });
  }

  return {
    openingBalance: openingForRange.toFixed(2),
    rows,
    totalDebit: round2(totalDebit).toFixed(2),
    totalCredit: round2(totalCredit).toFixed(2),
    closingBalance: running.toFixed(2),
  };
}

function describePartyTransaction(
  partyType: PartyType,
  category: TxnCategory,
  direction: TxnDirection,
  note: string | null,
): string {
  let label = "পেমেন্ট";
  if (category === "REFUND") {
    label = "রিফান্ড";
  } else if (partyType === "CUSTOMER") {
    label = direction === "IN" ? "পেমেন্ট (আদায়)" : "রিফান্ড";
  } else {
    label = direction === "OUT" ? "পেমেন্ট (পরিশোধ)" : "রিফান্ড";
  }
  return note?.trim() ? `${label} — ${note.trim()}` : label;
}

export async function getCustomerLedger(
  customerId: string,
  range: DateRange,
): Promise<PartyLedgerResult> {
  const [customer, sales, returns, txns] = await Promise.all([
    db.customer.findUnique({
      where: { id: customerId },
      select: { openingBalance: true },
    }),
    db.sale.findMany({
      where: {
        customerId,
        status: "POSTED",
        date: { lte: range.end },
      },
      select: { id: true, invoiceNo: true, date: true, total: true },
    }),
    db.saleReturn.findMany({
      where: {
        sale: { customerId, status: "POSTED" },
        date: { lte: range.end },
      },
      select: {
        id: true,
        date: true,
        total: true,
        sale: { select: { invoiceNo: true } },
      },
    }),
    db.transaction.findMany({
      where: {
        partyType: "CUSTOMER",
        partyId: customerId,
        status: "POSTED",
        date: { lte: range.end },
      },
      select: {
        id: true,
        date: true,
        direction: true,
        amount: true,
        category: true,
        note: true,
      },
    }),
  ]);

  if (!customer) {
    throw new Error("কাস্টমার পাওয়া যায়নি");
  }

  const events: RawLedgerEvent[] = [];

  for (const s of sales) {
    events.push({
      id: `sale-${s.id}`,
      date: s.date,
      description: `মেমো নং ${s.invoiceNo}`,
      debit: toDec(s.total),
      credit: 0,
      sortOrder: 1,
    });
  }

  for (const r of returns) {
    events.push({
      id: `sret-${r.id}`,
      date: r.date,
      description: `রিটার্ন (মেমো নং ${r.sale.invoiceNo})`,
      debit: 0,
      credit: toDec(r.total),
      sortOrder: 2,
    });
  }

  for (const t of txns) {
    const isPaymentIn = t.direction === "IN";
    events.push({
      id: `txn-${t.id}`,
      date: t.date,
      description: describePartyTransaction(
        "CUSTOMER",
        t.category,
        t.direction,
        t.note,
      ),
      debit: isPaymentIn ? 0 : toDec(t.amount),
      credit: isPaymentIn ? toDec(t.amount) : 0,
      sortOrder: 3,
    });
  }

  return buildLedger(customer.openingBalance, events, range);
}

export async function getSupplierLedger(
  supplierId: string,
  range: DateRange,
): Promise<PartyLedgerResult> {
  const [supplier, purchases, returns, txns] = await Promise.all([
    db.supplier.findUnique({
      where: { id: supplierId },
      select: { openingBalance: true },
    }),
    db.purchase.findMany({
      where: {
        supplierId,
        status: "POSTED",
        date: { lte: range.end },
      },
      select: { id: true, invoiceNo: true, date: true, total: true },
    }),
    db.purchaseReturn.findMany({
      where: {
        purchase: { supplierId, status: "POSTED" },
        date: { lte: range.end },
      },
      select: {
        id: true,
        date: true,
        total: true,
        purchase: { select: { invoiceNo: true } },
      },
    }),
    db.transaction.findMany({
      where: {
        partyType: "SUPPLIER",
        partyId: supplierId,
        status: "POSTED",
        date: { lte: range.end },
      },
      select: {
        id: true,
        date: true,
        direction: true,
        amount: true,
        category: true,
        note: true,
      },
    }),
  ]);

  if (!supplier) {
    throw new Error("সাপ্লায়ার পাওয়া যায়নি");
  }

  const events: RawLedgerEvent[] = [];

  for (const p of purchases) {
    events.push({
      id: `pur-${p.id}`,
      date: p.date,
      description: `মেমো নং ${p.invoiceNo}`,
      debit: toDec(p.total),
      credit: 0,
      sortOrder: 1,
    });
  }

  for (const r of returns) {
    events.push({
      id: `pret-${r.id}`,
      date: r.date,
      description: `রিটার্ন (মেমো নং ${r.purchase.invoiceNo})`,
      debit: 0,
      credit: toDec(r.total),
      sortOrder: 2,
    });
  }

  for (const t of txns) {
    const isPaymentOut = t.direction === "OUT";
    events.push({
      id: `txn-${t.id}`,
      date: t.date,
      description: describePartyTransaction(
        "SUPPLIER",
        t.category,
        t.direction,
        t.note,
      ),
      debit: isPaymentOut ? 0 : toDec(t.amount),
      credit: isPaymentOut ? toDec(t.amount) : 0,
      sortOrder: 3,
    });
  }

  return buildLedger(supplier.openingBalance, events, range);
}
