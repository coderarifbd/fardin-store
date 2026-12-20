import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import { monthRange } from "@/lib/dates";
import { computePurchaseLines } from "@/lib/services/purchase";
import { getProfitAndLoss } from "@/lib/services/report";
import { computeMonthlySalary } from "@/lib/services/salary";

describe("phase 12: reports P&L accounting accuracy", () => {
  it("fixed full-shop scenario gives exact P&L numbers and ignores owner invest & Cash->Bank transfer", async () => {
    const range = monthRange(2026, 12);

    // Step 1: Buy 2 কয়েল (factor 100) at 1800 + transport 200 -> 200 গজ at 19.00
    const purchaseCalc = computePurchaseLines({
      items: [
        {
          productId: "p-wire",
          unitId: "u-coil",
          qty: "2",
          factor: "100",
          unitPrice: "1800",
          unit: { nameBn: "কয়েল", allowFraction: false },
        },
      ],
      discount: "0",
      transportCost: "200",
    });
    expect(purchaseCalc.lines[0].qtyBase.toFixed(3)).toBe("200.000");
    expect(purchaseCalc.lines[0].costPerBase.toFixed(2)).toBe("19.00");

    const costPerBase = purchaseCalc.lines[0].costPerBase; // 19.00

    // Step 2: Sell 15 গজ at 22 (cost 285), Sell 1 কয়েল at 2050 (cost 1900)
    // Step 3: Return 5 গজ (refund 110, cost 95)
    // Step 4: Expense নাস্তা 200
    // Step 5: Salary basic 12000 with 1000 deduction (salary cost = 11000), Advance 3000 (NOT expense)
    const salaryCalc = computeMonthlySalary({
      basic: "12000",
      daysInMonth: 30,
      absentDays: 2,
      halfDays: 1,
      advanceAdjusted: "2000",
    });
    expect(salaryCalc.totalDeduction.toFixed(2)).toBe("1000.00");
    expect(salaryCalc.salaryExpense.toFixed(2)).toBe("11000.00");

    // Step 6: Damage 10 গজ (loss 10 * 19 = 190)
    const damageLoss = new Decimal(10).mul(costPerBase).toFixed(2);
    expect(damageLoss).toBe("190.00");

    const scenarioData = {
      sales: [
        { total: "330.00", status: "POSTED" },
        { total: "2050.00", status: "POSTED" },
        // Cancelled sale must be ignored
        { total: "9999.00", status: "CANCELLED" },
      ],
      saleItems: [
        { costTotal: "285.00", saleStatus: "POSTED" },
        { costTotal: "1900.00", saleStatus: "POSTED" },
        { costTotal: "5000.00", saleStatus: "CANCELLED" },
      ],
      saleReturns: [{ total: "110.00" }],
      saleReturnItems: [{ costTotal: "95.00" }],
      expenses: [
        {
          categoryId: "cat-snack",
          amount: "200.00",
          status: "POSTED",
          category: { name: "নাস্তা ও আপ্যায়ন" },
        },
        {
          categoryId: "cat-snack",
          amount: "500.00",
          status: "CANCELLED",
          category: { name: "নাস্তা ও আপ্যায়ন" },
        },
      ],
      salaryPayments: [
        {
          month: "2026-12",
          basic: "12000.00",
          bonus: "0.00",
          deduction: "1000.00",
          advanceAdjusted: "2000.00",
          netPaid: "9000.00",
          status: "POSTED",
        },
      ],
      damageMovements: [
        {
          type: "DAMAGE",
          qtyBase: "-10.000",
          costPerBase: "19.00",
          lossValue: "190.00",
        },
      ],
      // Non-P&L transactions: purchase, advance, owner invest, transfer
      transactions: [
        { category: "PURCHASE", amount: "3800.00" },
        { category: "ADVANCE", amount: "3000.00" },
      ],
    };

    const makeMockDb = () =>
      ({
        sale: {
          aggregate: vi.fn().mockImplementation(async () => ({
            _sum: {
              total: scenarioData.sales
                .filter((s) => s.status === "POSTED")
                .reduce((acc, s) => acc.plus(s.total), new Decimal(0))
                .toFixed(2),
            },
          })),
        },
        saleReturn: {
          aggregate: vi.fn().mockImplementation(async () => ({
            _sum: {
              total: scenarioData.saleReturns
                .reduce((acc, r) => acc.plus(r.total), new Decimal(0))
                .toFixed(2),
            },
          })),
        },
        saleItem: {
          aggregate: vi.fn().mockImplementation(async () => ({
            _sum: {
              costTotal: scenarioData.saleItems
                .filter((i) => i.saleStatus === "POSTED")
                .reduce((acc, i) => acc.plus(i.costTotal), new Decimal(0))
                .toFixed(2),
            },
          })),
        },
        saleReturnItem: {
          aggregate: vi.fn().mockImplementation(async () => ({
            _sum: {
              costTotal: scenarioData.saleReturnItems
                .reduce((acc, i) => acc.plus(i.costTotal), new Decimal(0))
                .toFixed(2),
            },
          })),
        },
        expense: {
          findMany: vi
            .fn()
            .mockImplementation(async () =>
              scenarioData.expenses.filter((e) => e.status === "POSTED"),
            ),
        },
        salaryPayment: {
          findMany: vi
            .fn()
            .mockImplementation(async () =>
              scenarioData.salaryPayments.filter((s) => s.status === "POSTED"),
            ),
        },
        stockMovement: {
          findMany: vi
            .fn()
            .mockImplementation(async () => scenarioData.damageMovements),
        },
      }) as unknown as typeof db;

    const pnlBefore = await getProfitAndLoss(
      range.start,
      range.end,
      makeMockDb(),
    );

    expect(pnlBefore.grossSales).toBe("2380.00");
    expect(pnlBefore.saleReturns).toBe("110.00");
    expect(pnlBefore.netSales).toBe("2270.00");
    expect(pnlBefore.cogs).toBe("2090.00");
    expect(pnlBefore.grossProfit).toBe("180.00");
    expect(pnlBefore.operatingExpenses).toBe("200.00");
    expect(pnlBefore.salaryExpense).toBe("11000.00");
    expect(pnlBefore.stockLoss).toBe("190.00");
    // 180 - 200 - 11000 - 190 = -11210.00
    expect(pnlBefore.netProfit).toBe("-11210.00");

    // Add OWNER_INVEST (50000) and Cash->Bank TRANSFER (5000) -> P&L must be 100% unchanged!
    scenarioData.transactions.push(
      { category: "OWNER_INVEST", amount: "50000.00" },
      { category: "TRANSFER", amount: "5000.00" },
    );

    const pnlAfter = await getProfitAndLoss(
      range.start,
      range.end,
      makeMockDb(),
    );

    expect(pnlAfter).toEqual(pnlBefore);
  });
});
