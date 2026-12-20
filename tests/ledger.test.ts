import { describe, expect, it } from "vitest";
import { monthRange } from "@/lib/dates";
import { buildLedger, type RawLedgerEvent } from "@/lib/services/ledger";

describe("party ledger running balance", () => {
  it("computes running and closing balance with opening balance + one sale + one payment", () => {
    const range = monthRange(2026, 6);
    const events: RawLedgerEvent[] = [
      {
        id: "sale-1",
        date: new Date("2026-06-05T10:00:00+06:00"),
        description: "মেমো নং INV-0001",
        debit: "1200.50",
        credit: "0",
        sortOrder: 1,
      },
      {
        id: "pay-1",
        date: new Date("2026-06-10T15:30:00+06:00"),
        description: "পেমেন্ট (আদায়)",
        debit: "0",
        credit: "1000.00",
        sortOrder: 3,
      },
    ];

    const ledger = buildLedger("500.00", events, range);

    expect(ledger.openingBalance).toBe("500.00");
    expect(ledger.rows).toHaveLength(3);
    expect(ledger.rows[0]).toMatchObject({
      description: "শুরুর বাকি",
      runningBalance: "500.00",
      isOpening: true,
    });
    expect(ledger.rows[1]).toMatchObject({
      description: "মেমো নং INV-0001",
      debit: "1200.50",
      credit: "0.00",
      runningBalance: "1700.50",
    });
    expect(ledger.rows[2]).toMatchObject({
      description: "পেমেন্ট (আদায়)",
      debit: "0.00",
      credit: "1000.00",
      runningBalance: "700.50",
    });
    expect(ledger.totalDebit).toBe("1200.50");
    expect(ledger.totalCredit).toBe("1000.00");
    expect(ledger.closingBalance).toBe("700.50");
  });

  it("rolls prior events into range opening balance and ignores events after range end", () => {
    const range = monthRange(2026, 6);
    const events: RawLedgerEvent[] = [
      // Before June -> rolls into opening balance (500 + 800 - 300 = 1000)
      {
        id: "sale-prev",
        date: new Date("2026-05-20T12:00:00+06:00"),
        description: "মেমো নং INV-0000",
        debit: "800",
        credit: "0",
      },
      {
        id: "pay-prev",
        date: new Date("2026-05-25T12:00:00+06:00"),
        description: "পেমেন্ট (আদায়)",
        debit: "0",
        credit: "300",
      },
      // Inside June -> 1000 + 400 - 150 (return) = 1250
      {
        id: "sale-june",
        date: new Date("2026-06-03T11:00:00+06:00"),
        description: "মেমো নং INV-0002",
        debit: "400",
        credit: "0",
      },
      {
        id: "ret-june",
        date: new Date("2026-06-04T14:00:00+06:00"),
        description: "রিটার্ন (মেমো নং INV-0002)",
        debit: "0",
        credit: "150",
      },
      // After June -> excluded
      {
        id: "sale-july",
        date: new Date("2026-07-02T09:00:00+06:00"),
        description: "মেমো নং INV-0003",
        debit: "999",
        credit: "0",
      },
    ];

    const ledger = buildLedger("500", events, range);

    expect(ledger.openingBalance).toBe("1000.00");
    expect(ledger.rows).toHaveLength(3); // opening + june sale + june return
    expect(ledger.totalDebit).toBe("400.00");
    expect(ledger.totalCredit).toBe("150.00");
    expect(ledger.closingBalance).toBe("1250.00");
  });
});
