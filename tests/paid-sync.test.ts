import { describe, expect, it } from "vitest";
import Decimal from "decimal.js";
import { capPaymentRowsToTotal, syncPaidOnTotalChange } from "@/lib/paid-sync";

describe("paid-amount auto-sync behavior", () => {
  it("auto-fills and stays in sync with grand total until user edits paid", () => {
    const afterAdd = syncPaidOnTotalChange({
      paidEdited: false,
      currentPaid: "",
      prevTotal: "0.00",
      nextTotal: "670.00",
    });
    expect(afterAdd.paid).toBe("670.00");
    expect(afterAdd.capped).toBe(false);

    const afterQtyAndTransport = syncPaidOnTotalChange({
      paidEdited: false,
      currentPaid: "670.00",
      prevTotal: "670.00",
      nextTotal: "1540.00",
    });
    expect(afterQtyAndTransport.paid).toBe("1540.00");
    expect(afterQtyAndTransport.capped).toBe(false);

    const afterClear = syncPaidOnTotalChange({
      paidEdited: false,
      currentPaid: "1540.00",
      prevTotal: "1540.00",
      nextTotal: "0.00",
    });
    expect(afterClear.paid).toBe("");
  });

  it("preserves manually typed paid amount when qty/total increases", () => {
    const afterIncrease = syncPaidOnTotalChange({
      paidEdited: true,
      currentPaid: "300",
      prevTotal: "670.00",
      nextTotal: "1340.00",
    });
    expect(afterIncrease.paid).toBe("300");
    expect(afterIncrease.capped).toBe(false);
    expect(afterIncrease.cappedNote).toBeNull();
  });

  it("caps manually typed paid at total with a Bangla note when grand total drops below paid", () => {
    const afterDrop = syncPaidOnTotalChange({
      paidEdited: true,
      currentPaid: "300",
      prevTotal: "670.00",
      nextTotal: "200.00",
    });
    expect(afterDrop.paid).toBe("200.00");
    expect(afterDrop.capped).toBe(true);
    expect(afterDrop.cappedNote).toContain("সমন্বয় করা হয়েছে");
  });

  it("caps multi-row POS split payments when total drops below tendered sum", () => {
    const rows = [
      { key: "p1", accountId: "cash", amount: "1000.00" },
      { key: "p2", accountId: "bkash", amount: "500.00" },
    ];
    const capped = capPaymentRowsToTotal(rows, new Decimal("1200.00"));
    expect(capped[0]!.amount).toBe("1000.00");
    expect(capped[1]!.amount).toBe("200.00");
  });
});
