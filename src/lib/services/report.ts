/**
 * Fardin Store — Financial & Management Reporting Service
 *
 * ACCOUNTING RULES (strictly enforced across every report in this file):
 * 1. All date boundaries are computed in the `Asia/Dhaka` timezone (`src/lib/dates.ts`).
 * 2. Only POSTED records are included — DRAFT and CANCELLED records are ignored everywhere.
 * 3. All monetary & quantity arithmetic uses `decimal.js` (`src/lib/money.ts`).
 * 4. Profit & Loss (Income Statement):
 *    - grossSales        = Σ Sale.total (after line + invoice discounts)
 *    - saleReturns       = Σ SaleReturn.total
 *    - netSales          = grossSales − saleReturns
 *    - cogs              = Σ SaleItem.costTotal − Σ SaleReturnItem.costTotal
 *    - grossProfit       = netSales − cogs
 *    - grossMarginPct    = netSales > 0 ? (grossProfit / netSales) × 100 : 0
 *    - operatingExpenses = Σ Expense.amount (status POSTED, grouped by category)
 *    - salaryExpense     = Σ (basic + bonus − deduction) of POSTED SalaryPayments
 *                          (full salary cost is expensed even if part was paid earlier
 *                           via an employee advance; advances themselves are NOT expense
 *                           and only reduce cash when given)
 *    - stockLoss         = Σ DAMAGE StockMovement value (lossValue ?? |qtyBase| × costPerBase)
 *    - netProfit         = grossProfit − operatingExpenses − salaryExpense − stockLoss
 * 5. Purchases (buying inventory), OWNER_INVEST, OWNER_WITHDRAW, TRANSFER, ADVANCE,
 *    CUSTOMER_PAYMENT, and SUPPLIER_PAYMENT are NEVER income or expense in P&L.
 */

import Decimal from "decimal.js";
import { eachDayOfInterval, subDays } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type { AccountType, TxnCategory } from "@/generated/prisma/client";
import { TXN_CATEGORY_LABELS_BN } from "@/lib/account-labels";
import { db } from "@/lib/db";
import { dayRange, DHAKA_TZ, dhakaNow, formatShortDateBn, monthRange } from "@/lib/dates";
import { formatYearMonthBn } from "@/lib/employee-labels";
import {
  add,
  div,
  mul,
  round2,
  sub,
  toDec,
} from "@/lib/money";
import {
  currentDhakaYearMonth,
  getPendingRecurringExpenses,
  type RecurringExpenseItem,
} from "@/lib/services/expenses";
import {
  getDuesOverview,
  type DuesOverviewData,
} from "@/lib/services/payments";
import { computeSaleLineNetTotals } from "@/lib/services/returns";
import { formatStock } from "@/lib/units-core";

function enumerateYearMonthsInRange(from: Date, to: Date): string[] {
  const startYm = formatInTimeZone(from, DHAKA_TZ, "yyyy-MM");
  const endYm = formatInTimeZone(to, DHAKA_TZ, "yyyy-MM");
  const [sy, sm] = startYm.split("-").map(Number);
  const [ey, em] = endYm.split("-").map(Number);

  const months: string[] = [];
  let y = sy;
  let m = sm;
  while (y < ey || (y === ey && m <= em)) {
    months.push(`${y}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

function isSingleDhakaDayRange(from: Date, to: Date): boolean {
  return (
    formatInTimeZone(from, DHAKA_TZ, "yyyy-MM-dd") ===
    formatInTimeZone(to, DHAKA_TZ, "yyyy-MM-dd")
  );
}

// ---------------------------------------------------------------------------
// 1. Profit & Loss
// ---------------------------------------------------------------------------

export interface ExpenseCategorySummaryRow {
  categoryId: string;
  categoryName: string;
  count: number;
  amount: string;
  sharePct: string;
}

export interface ProfitAndLossReport {
  from: string;
  to: string;
  grossSales: string;
  saleReturns: string;
  netSales: string;
  cogs: string;
  grossProfit: string;
  grossMarginPct: string;
  operatingExpenses: string;
  expensesByCategory: ExpenseCategorySummaryRow[];
  salaryExpense: string;
  stockLoss: string;
  totalExpenses: string;
  netProfit: string;
}

export async function getProfitAndLoss(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<ProfitAndLossReport> {
  const singleDay = isSingleDhakaDayRange(from, to);
  const months = enumerateYearMonthsInRange(from, to);

  const [
    salesAgg,
    saleReturnsAgg,
    saleItemsAgg,
    saleReturnItemsAgg,
    expenses,
    salaries,
    damageMovements,
  ] = await Promise.all([
    prismaClient.sale.aggregate({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      _sum: { total: true },
    }),
    prismaClient.saleReturn.aggregate({
      where: {
        sale: { status: "POSTED" },
        date: { gte: from, lte: to },
      },
      _sum: { total: true },
    }),
    prismaClient.saleItem.aggregate({
      where: {
        sale: { status: "POSTED", date: { gte: from, lte: to } },
      },
      _sum: { costTotal: true },
    }),
    prismaClient.saleReturnItem.aggregate({
      where: {
        saleReturn: {
          sale: { status: "POSTED" },
          date: { gte: from, lte: to },
        },
      },
      _sum: { costTotal: true },
    }),
    prismaClient.expense.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: {
        categoryId: true,
        amount: true,
        category: { select: { name: true } },
      },
    }),
    prismaClient.salaryPayment.findMany({
      where: singleDay
        ? { status: "POSTED", paidAt: { gte: from, lte: to } }
        : { status: "POSTED", month: { in: months } },
      select: { basic: true, bonus: true, deduction: true },
    }),
    prismaClient.stockMovement.findMany({
      where: { type: "DAMAGE", date: { gte: from, lte: to } },
      select: { qtyBase: true, costPerBase: true, lossValue: true },
    }),
  ]);

  const grossSales = round2(salesAgg._sum.total ?? 0);
  const saleReturns = round2(saleReturnsAgg._sum.total ?? 0);
  const netSales = round2(sub(grossSales, saleReturns));

  const saleCost = round2(saleItemsAgg._sum.costTotal ?? 0);
  const returnCost = round2(saleReturnItemsAgg._sum.costTotal ?? 0);
  const cogs = round2(sub(saleCost, returnCost));

  const grossProfit = round2(sub(netSales, cogs));
  const grossMarginPct = netSales.gt(0)
    ? round2(mul(div(grossProfit, netSales), 100))
    : new Decimal(0);

  // Operating expenses by category
  const catMap = new Map<
    string,
    { categoryId: string; categoryName: string; count: number; amount: Decimal }
  >();
  let operatingExpenses = new Decimal(0);
  for (const e of expenses) {
    const amt = round2(e.amount);
    operatingExpenses = add(operatingExpenses, amt);
    const cur = catMap.get(e.categoryId) ?? {
      categoryId: e.categoryId,
      categoryName: e.category.name,
      count: 0,
      amount: new Decimal(0),
    };
    cur.count += 1;
    cur.amount = add(cur.amount, amt);
    catMap.set(e.categoryId, cur);
  }
  operatingExpenses = round2(operatingExpenses);

  const expensesByCategory: ExpenseCategorySummaryRow[] = Array.from(
    catMap.values(),
  )
    .sort((a, b) => b.amount.cmp(a.amount))
    .map((c) => ({
      categoryId: c.categoryId,
      categoryName: c.categoryName,
      count: c.count,
      amount: round2(c.amount).toFixed(2),
      sharePct: operatingExpenses.gt(0)
        ? round2(mul(div(c.amount, operatingExpenses), 100)).toFixed(2)
        : "0.00",
    }));

  // Salary expense = Σ (basic + bonus − deduction)
  let salaryExpense = new Decimal(0);
  for (const s of salaries) {
    const cost = round2(sub(add(s.basic, s.bonus), s.deduction));
    salaryExpense = add(salaryExpense, cost);
  }
  salaryExpense = round2(salaryExpense);

  // Stock loss from DAMAGE movements
  let stockLoss = new Decimal(0);
  for (const d of damageMovements) {
    const val =
      d.lossValue !== null && d.lossValue !== undefined
        ? round2(d.lossValue)
        : round2(mul(toDec(d.qtyBase).abs(), d.costPerBase));
    stockLoss = add(stockLoss, val);
  }
  stockLoss = round2(stockLoss);

  const totalExpenses = round2(
    add(add(operatingExpenses, salaryExpense), stockLoss),
  );
  const netProfit = round2(sub(grossProfit, totalExpenses));

  return {
    from: from.toISOString(),
    to: to.toISOString(),
    grossSales: grossSales.toFixed(2),
    saleReturns: saleReturns.toFixed(2),
    netSales: netSales.toFixed(2),
    cogs: cogs.toFixed(2),
    grossProfit: grossProfit.toFixed(2),
    grossMarginPct: grossMarginPct.toFixed(2),
    operatingExpenses: operatingExpenses.toFixed(2),
    expensesByCategory,
    salaryExpense: salaryExpense.toFixed(2),
    stockLoss: stockLoss.toFixed(2),
    totalExpenses: totalExpenses.toFixed(2),
    netProfit: netProfit.toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// 2. Cash Flow
// ---------------------------------------------------------------------------

export interface CashFlowCategoryItem {
  category: TxnCategory;
  labelBn: string;
  amount: string;
}

export interface AccountCashFlowRow {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  openingBalance: string;
  inByCategory: CashFlowCategoryItem[];
  outByCategory: CashFlowCategoryItem[];
  totalIn: string;
  totalOut: string;
  closingBalance: string;
}

export interface CashFlowReport {
  accounts: AccountCashFlowRow[];
  totalOpening: string;
  totalIn: string;
  totalOut: string;
  totalClosing: string;
}

export async function getCashFlow(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<CashFlowReport> {
  const [accounts, beforeGroups, rangeGroups] = await Promise.all([
    prismaClient.account.findMany({
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    prismaClient.transaction.groupBy({
      by: ["accountId", "direction"],
      where: { status: "POSTED", date: { lt: from } },
      _sum: { amount: true },
    }),
    prismaClient.transaction.groupBy({
      by: ["accountId", "direction", "category"],
      where: { status: "POSTED", date: { gte: from, lte: to } },
      _sum: { amount: true },
    }),
  ]);

  const beforeInMap = new Map<string, Decimal>();
  const beforeOutMap = new Map<string, Decimal>();
  for (const g of beforeGroups) {
    const amt = round2(g._sum.amount ?? 0);
    if (g.direction === "IN") {
      beforeInMap.set(g.accountId, add(beforeInMap.get(g.accountId) ?? 0, amt));
    } else {
      beforeOutMap.set(
        g.accountId,
        add(beforeOutMap.get(g.accountId) ?? 0, amt),
      );
    }
  }

  let grandOpening = new Decimal(0);
  let grandIn = new Decimal(0);
  let grandOut = new Decimal(0);
  let grandClosing = new Decimal(0);

  const rows: AccountCashFlowRow[] = accounts.map((acc) => {
    const opening = round2(
      sub(
        add(acc.openingBalance, beforeInMap.get(acc.id) ?? 0),
        beforeOutMap.get(acc.id) ?? 0,
      ),
    );

    const inByCategory: CashFlowCategoryItem[] = [];
    const outByCategory: CashFlowCategoryItem[] = [];
    let totalIn = new Decimal(0);
    let totalOut = new Decimal(0);

    for (const g of rangeGroups) {
      if (g.accountId !== acc.id) continue;
      const amt = round2(g._sum.amount ?? 0);
      if (amt.lte(0)) continue;
      const entry: CashFlowCategoryItem = {
        category: g.category,
        labelBn: TXN_CATEGORY_LABELS_BN[g.category],
        amount: amt.toFixed(2),
      };
      if (g.direction === "IN") {
        totalIn = add(totalIn, amt);
        inByCategory.push(entry);
      } else {
        totalOut = add(totalOut, amt);
        outByCategory.push(entry);
      }
    }

    totalIn = round2(totalIn);
    totalOut = round2(totalOut);
    const closing = round2(sub(add(opening, totalIn), totalOut));

    grandOpening = add(grandOpening, opening);
    grandIn = add(grandIn, totalIn);
    grandOut = add(grandOut, totalOut);
    grandClosing = add(grandClosing, closing);

    return {
      accountId: acc.id,
      accountName: acc.name,
      accountType: acc.type,
      openingBalance: opening.toFixed(2),
      inByCategory,
      outByCategory,
      totalIn: totalIn.toFixed(2),
      totalOut: totalOut.toFixed(2),
      closingBalance: closing.toFixed(2),
    };
  });

  return {
    accounts: rows,
    totalOpening: round2(grandOpening).toFixed(2),
    totalIn: round2(grandIn).toFixed(2),
    totalOut: round2(grandOut).toFixed(2),
    totalClosing: round2(grandClosing).toFixed(2),
  };
}

// ---------------------------------------------------------------------------
// 3. Day Closing
// ---------------------------------------------------------------------------

export interface DayClosingMemoRow {
  id: string;
  invoiceNo: string;
  date: string;
  customerName: string;
  cashierName: string;
  total: string;
  paid: string;
  due: string;
}

export interface DayClosingReport {
  dateYmd: string;
  salesCount: number;
  salesTotal: string;
  cashSales: string;
  dueSales: string;
  dueCollected: string;
  refunds: string;
  expenses: string;
  salaryPaid: string;
  advancePaid: string;
  supplierPayments: string;
  expectedCashInDrawer: string;
  memos: DayClosingMemoRow[];
}

export async function getDayClosing(
  date: Date | string,
  prismaClient: typeof db = db,
): Promise<DayClosingReport> {
  const range = dayRange(date);
  const dateYmd = formatInTimeZone(range.start, DHAKA_TZ, "yyyy-MM-dd");

  const [sales, dayTxns, cashAccounts] = await Promise.all([
    prismaClient.sale.findMany({
      where: {
        status: "POSTED",
        date: { gte: range.start, lte: range.end },
      },
      include: {
        customer: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    }),
    prismaClient.transaction.findMany({
      where: {
        status: "POSTED",
        date: { gte: range.start, lte: range.end },
      },
      select: { direction: true, category: true, amount: true },
    }),
    prismaClient.account.findMany({
      where: { type: "CASH" },
      select: { id: true, openingBalance: true },
    }),
  ]);

  const cashAccountIds = cashAccounts.map((a) => a.id);
  const cashUntilDayEnd =
    cashAccountIds.length > 0
      ? await prismaClient.transaction.groupBy({
          by: ["direction"],
          where: {
            accountId: { in: cashAccountIds },
            status: "POSTED",
            date: { lte: range.end },
          },
          _sum: { amount: true },
        })
      : [];

  let cashOpeningSum = new Decimal(0);
  for (const c of cashAccounts) {
    cashOpeningSum = add(cashOpeningSum, c.openingBalance);
  }
  let cashInUntilEnd = new Decimal(0);
  let cashOutUntilEnd = new Decimal(0);
  for (const g of cashUntilDayEnd) {
    if (g.direction === "IN") cashInUntilEnd = round2(g._sum.amount ?? 0);
    else cashOutUntilEnd = round2(g._sum.amount ?? 0);
  }
  const expectedCashInDrawer = round2(
    sub(add(cashOpeningSum, cashInUntilEnd), cashOutUntilEnd),
  );

  let salesTotal = new Decimal(0);
  let cashSales = new Decimal(0);
  let dueSales = new Decimal(0);
  for (const s of sales) {
    salesTotal = add(salesTotal, s.total);
    cashSales = add(cashSales, s.paid);
    dueSales = add(dueSales, s.due);
  }

  let dueCollected = new Decimal(0);
  let refunds = new Decimal(0);
  let expenses = new Decimal(0);
  let salaryPaid = new Decimal(0);
  let advancePaid = new Decimal(0);
  let supplierPayments = new Decimal(0);

  for (const t of dayTxns) {
    const amt = round2(t.amount);
    if (t.category === "CUSTOMER_PAYMENT" && t.direction === "IN") {
      dueCollected = add(dueCollected, amt);
    } else if (t.category === "REFUND" && t.direction === "OUT") {
      refunds = add(refunds, amt);
    } else if (t.category === "EXPENSE" && t.direction === "OUT") {
      expenses = add(expenses, amt);
    } else if (t.category === "SALARY" && t.direction === "OUT") {
      salaryPaid = add(salaryPaid, amt);
    } else if (t.category === "ADVANCE" && t.direction === "OUT") {
      advancePaid = add(advancePaid, amt);
    } else if (
      (t.category === "SUPPLIER_PAYMENT" || t.category === "PURCHASE") &&
      t.direction === "OUT"
    ) {
      supplierPayments = add(supplierPayments, amt);
    }
  }

  return {
    dateYmd,
    salesCount: sales.length,
    salesTotal: round2(salesTotal).toFixed(2),
    cashSales: round2(cashSales).toFixed(2),
    dueSales: round2(dueSales).toFixed(2),
    dueCollected: round2(dueCollected).toFixed(2),
    refunds: round2(refunds).toFixed(2),
    expenses: round2(expenses).toFixed(2),
    salaryPaid: round2(salaryPaid).toFixed(2),
    advancePaid: round2(advancePaid).toFixed(2),
    supplierPayments: round2(supplierPayments).toFixed(2),
    expectedCashInDrawer: expectedCashInDrawer.toFixed(2),
    memos: sales.map((s) => ({
      id: s.id,
      invoiceNo: s.invoiceNo,
      date: s.date.toISOString(),
      customerName: s.customer.name,
      cashierName: s.createdBy.name,
      total: round2(s.total).toFixed(2),
      paid: round2(s.paid).toFixed(2),
      due: round2(s.due).toFixed(2),
    })),
  };
}

// ---------------------------------------------------------------------------
// 4. Breakdowns: Product / Customer / Cashier / Supplier / Expense / Stock / Dues
// ---------------------------------------------------------------------------

export interface ProductSalesReportRow {
  productId: string;
  sku: string;
  productName: string;
  productNameBn: string | null;
  baseUnitNameBn: string;
  qtyBase: string;
  qtyDisplay: string;
  netSales: string;
  cost: string;
  profit: string;
  marginPct: string;
}

export async function getSalesByProduct(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<ProductSalesReportRow[]> {
  const [sales, returnItems] = await Promise.all([
    prismaClient.sale.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: {
        id: true,
        discount: true,
        items: {
          select: {
            id: true,
            productId: true,
            qty: true,
            qtyBase: true,
            lineTotal: true,
            costTotal: true,
          },
        },
      },
    }),
    prismaClient.saleReturnItem.findMany({
      where: {
        saleReturn: {
          sale: { status: "POSTED" },
          date: { gte: from, lte: to },
        },
      },
      select: {
        qtyBase: true,
        amount: true,
        costTotal: true,
        saleItem: { select: { productId: true } },
      },
    }),
  ]);

  const agg = new Map<
    string,
    { qtyBase: Decimal; netSales: Decimal; cost: Decimal }
  >();

  for (const s of sales) {
    const netMap = computeSaleLineNetTotals(s.items, s.discount);
    for (const item of s.items) {
      const cur = agg.get(item.productId) ?? {
        qtyBase: new Decimal(0),
        netSales: new Decimal(0),
        cost: new Decimal(0),
      };
      const lineNet = netMap.get(item.id)?.netLineTotal ?? round2(item.lineTotal);
      cur.qtyBase = add(cur.qtyBase, item.qtyBase);
      cur.netSales = add(cur.netSales, lineNet);
      cur.cost = add(cur.cost, item.costTotal);
      agg.set(item.productId, cur);
    }
  }

  for (const ri of returnItems) {
    const pid = ri.saleItem.productId;
    const cur = agg.get(pid) ?? {
      qtyBase: new Decimal(0),
      netSales: new Decimal(0),
      cost: new Decimal(0),
    };
    cur.qtyBase = sub(cur.qtyBase, ri.qtyBase);
    cur.netSales = sub(cur.netSales, ri.amount);
    cur.cost = sub(cur.cost, ri.costTotal);
    agg.set(pid, cur);
  }

  const productIds = Array.from(agg.keys());
  if (productIds.length === 0) return [];

  const products = await prismaClient.product.findMany({
    where: { id: { in: productIds } },
    include: {
      baseUnit: { select: { id: true, nameBn: true, dimension: true } },
      productUnits: {
        include: {
          unit: { select: { id: true, nameBn: true, dimension: true } },
        },
      },
    },
  });
  const prodMap = new Map(products.map((p) => [p.id, p]));

  return productIds
    .map((pid) => {
      const prod = prodMap.get(pid);
      const val = agg.get(pid)!;
      const qtyBase = val.qtyBase.toDecimalPlaces(3, Decimal.ROUND_HALF_UP);
      const netSales = round2(val.netSales);
      const cost = round2(val.cost);
      const profit = round2(sub(netSales, cost));
      const marginPct = netSales.gt(0)
        ? round2(mul(div(profit, netSales), 100))
        : new Decimal(0);

      const absDisplay = prod
        ? formatStock(qtyBase.abs(), prod.productUnits, prod.baseUnit)
        : qtyBase.abs().toString();
      const qtyDisplay = qtyBase.lt(0) ? `−${absDisplay}` : absDisplay;

      return {
        productId: pid,
        sku: prod?.sku ?? "—",
        productName: prod?.name ?? "—",
        productNameBn: prod?.nameBn ?? null,
        baseUnitNameBn: prod?.baseUnit.nameBn ?? "",
        qtyBase: qtyBase.toString(),
        qtyDisplay,
        netSales: netSales.toFixed(2),
        cost: cost.toFixed(2),
        profit: profit.toFixed(2),
        marginPct: marginPct.toFixed(2),
      };
    })
    .sort((a, b) => Number(b.profit) - Number(a.profit));
}

export interface CustomerSalesReportRow {
  customerId: string;
  customerName: string;
  phone: string | null;
  invoiceCount: number;
  grossSales: string;
  returns: string;
  netSales: string;
  paid: string;
  due: string;
  profit: string;
}

export async function getSalesByCustomer(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<CustomerSalesReportRow[]> {
  const [sales, returns] = await Promise.all([
    prismaClient.sale.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: {
        customerId: true,
        total: true,
        paid: true,
        due: true,
        costTotal: true,
        customer: { select: { name: true, phone: true } },
      },
    }),
    prismaClient.saleReturn.findMany({
      where: {
        sale: { status: "POSTED" },
        date: { gte: from, lte: to },
      },
      select: {
        total: true,
        costTotal: true,
        sale: {
          select: {
            customerId: true,
            customer: { select: { name: true, phone: true } },
          },
        },
      },
    }),
  ]);

  const map = new Map<
    string,
    {
      customerId: string;
      customerName: string;
      phone: string | null;
      invoiceCount: number;
      grossSales: Decimal;
      returns: Decimal;
      paid: Decimal;
      due: Decimal;
      cost: Decimal;
    }
  >();

  for (const s of sales) {
    const cur = map.get(s.customerId) ?? {
      customerId: s.customerId,
      customerName: s.customer.name,
      phone: s.customer.phone,
      invoiceCount: 0,
      grossSales: new Decimal(0),
      returns: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
      cost: new Decimal(0),
    };
    cur.invoiceCount += 1;
    cur.grossSales = add(cur.grossSales, s.total);
    cur.paid = add(cur.paid, s.paid);
    cur.due = add(cur.due, s.due);
    cur.cost = add(cur.cost, s.costTotal);
    map.set(s.customerId, cur);
  }

  for (const r of returns) {
    const cid = r.sale.customerId;
    const cur = map.get(cid) ?? {
      customerId: cid,
      customerName: r.sale.customer.name,
      phone: r.sale.customer.phone,
      invoiceCount: 0,
      grossSales: new Decimal(0),
      returns: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
      cost: new Decimal(0),
    };
    cur.returns = add(cur.returns, r.total);
    cur.cost = sub(cur.cost, r.costTotal);
    map.set(cid, cur);
  }

  return Array.from(map.values())
    .map((c) => {
      const netSales = round2(sub(c.grossSales, c.returns));
      const profit = round2(sub(netSales, c.cost));
      return {
        customerId: c.customerId,
        customerName: c.customerName,
        phone: c.phone,
        invoiceCount: c.invoiceCount,
        grossSales: round2(c.grossSales).toFixed(2),
        returns: round2(c.returns).toFixed(2),
        netSales: netSales.toFixed(2),
        paid: round2(c.paid).toFixed(2),
        due: round2(c.due).toFixed(2),
        profit: profit.toFixed(2),
      };
    })
    .sort((a, b) => Number(b.netSales) - Number(a.netSales));
}

export interface CashierSalesReportRow {
  cashierId: string;
  cashierName: string;
  invoiceCount: number;
  grossSales: string;
  returns: string;
  netSales: string;
  profit: string;
}

export async function getSalesByCashier(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<CashierSalesReportRow[]> {
  const [sales, returns] = await Promise.all([
    prismaClient.sale.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: {
        createdById: true,
        total: true,
        costTotal: true,
        createdBy: { select: { name: true } },
      },
    }),
    prismaClient.saleReturn.findMany({
      where: {
        sale: { status: "POSTED" },
        date: { gte: from, lte: to },
      },
      select: {
        total: true,
        costTotal: true,
        sale: {
          select: {
            createdById: true,
            createdBy: { select: { name: true } },
          },
        },
      },
    }),
  ]);

  const map = new Map<
    string,
    {
      cashierId: string;
      cashierName: string;
      invoiceCount: number;
      grossSales: Decimal;
      returns: Decimal;
      cost: Decimal;
    }
  >();

  for (const s of sales) {
    const cur = map.get(s.createdById) ?? {
      cashierId: s.createdById,
      cashierName: s.createdBy.name,
      invoiceCount: 0,
      grossSales: new Decimal(0),
      returns: new Decimal(0),
      cost: new Decimal(0),
    };
    cur.invoiceCount += 1;
    cur.grossSales = add(cur.grossSales, s.total);
    cur.cost = add(cur.cost, s.costTotal);
    map.set(s.createdById, cur);
  }

  for (const r of returns) {
    const uid = r.sale.createdById;
    const cur = map.get(uid) ?? {
      cashierId: uid,
      cashierName: r.sale.createdBy.name,
      invoiceCount: 0,
      grossSales: new Decimal(0),
      returns: new Decimal(0),
      cost: new Decimal(0),
    };
    cur.returns = add(cur.returns, r.total);
    cur.cost = sub(cur.cost, r.costTotal);
    map.set(uid, cur);
  }

  return Array.from(map.values())
    .map((c) => {
      const netSales = round2(sub(c.grossSales, c.returns));
      const profit = round2(sub(netSales, c.cost));
      return {
        cashierId: c.cashierId,
        cashierName: c.cashierName,
        invoiceCount: c.invoiceCount,
        grossSales: round2(c.grossSales).toFixed(2),
        returns: round2(c.returns).toFixed(2),
        netSales: netSales.toFixed(2),
        profit: profit.toFixed(2),
      };
    })
    .sort((a, b) => Number(b.netSales) - Number(a.netSales));
}

export interface SupplierPurchasesReportRow {
  supplierId: string;
  supplierName: string;
  phone: string | null;
  invoiceCount: number;
  grossPurchases: string;
  returns: string;
  netPurchases: string;
  paid: string;
  due: string;
}

export async function getPurchasesBySupplier(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<SupplierPurchasesReportRow[]> {
  const [purchases, returns] = await Promise.all([
    prismaClient.purchase.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: {
        supplierId: true,
        total: true,
        paid: true,
        due: true,
        supplier: { select: { name: true, phone: true } },
      },
    }),
    prismaClient.purchaseReturn.findMany({
      where: {
        purchase: { status: "POSTED" },
        date: { gte: from, lte: to },
      },
      select: {
        total: true,
        purchase: {
          select: {
            supplierId: true,
            supplier: { select: { name: true, phone: true } },
          },
        },
      },
    }),
  ]);

  const map = new Map<
    string,
    {
      supplierId: string;
      supplierName: string;
      phone: string | null;
      invoiceCount: number;
      grossPurchases: Decimal;
      returns: Decimal;
      paid: Decimal;
      due: Decimal;
    }
  >();

  for (const p of purchases) {
    const cur = map.get(p.supplierId) ?? {
      supplierId: p.supplierId,
      supplierName: p.supplier.name,
      phone: p.supplier.phone,
      invoiceCount: 0,
      grossPurchases: new Decimal(0),
      returns: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
    };
    cur.invoiceCount += 1;
    cur.grossPurchases = add(cur.grossPurchases, p.total);
    cur.paid = add(cur.paid, p.paid);
    cur.due = add(cur.due, p.due);
    map.set(p.supplierId, cur);
  }

  for (const r of returns) {
    const sid = r.purchase.supplierId;
    const cur = map.get(sid) ?? {
      supplierId: sid,
      supplierName: r.purchase.supplier.name,
      phone: r.purchase.supplier.phone,
      invoiceCount: 0,
      grossPurchases: new Decimal(0),
      returns: new Decimal(0),
      paid: new Decimal(0),
      due: new Decimal(0),
    };
    cur.returns = add(cur.returns, r.total);
    map.set(sid, cur);
  }

  return Array.from(map.values())
    .map((s) => ({
      supplierId: s.supplierId,
      supplierName: s.supplierName,
      phone: s.phone,
      invoiceCount: s.invoiceCount,
      grossPurchases: round2(s.grossPurchases).toFixed(2),
      returns: round2(s.returns).toFixed(2),
      netPurchases: round2(sub(s.grossPurchases, s.returns)).toFixed(2),
      paid: round2(s.paid).toFixed(2),
      due: round2(s.due).toFixed(2),
    }))
    .sort((a, b) => Number(b.netPurchases) - Number(a.netPurchases));
}

export async function getExpensesByCategory(
  from: Date,
  to: Date,
  prismaClient: typeof db = db,
): Promise<{ total: string; rows: ExpenseCategorySummaryRow[] }> {
  const expenses = await prismaClient.expense.findMany({
    where: { status: "POSTED", date: { gte: from, lte: to } },
    select: {
      categoryId: true,
      amount: true,
      category: { select: { name: true } },
    },
  });

  const map = new Map<
    string,
    { categoryId: string; categoryName: string; count: number; amount: Decimal }
  >();
  let total = new Decimal(0);
  for (const e of expenses) {
    const amt = round2(e.amount);
    total = add(total, amt);
    const cur = map.get(e.categoryId) ?? {
      categoryId: e.categoryId,
      categoryName: e.category.name,
      count: 0,
      amount: new Decimal(0),
    };
    cur.count += 1;
    cur.amount = add(cur.amount, amt);
    map.set(e.categoryId, cur);
  }
  total = round2(total);

  return {
    total: total.toFixed(2),
    rows: Array.from(map.values())
      .sort((a, b) => b.amount.cmp(a.amount))
      .map((c) => ({
        categoryId: c.categoryId,
        categoryName: c.categoryName,
        count: c.count,
        amount: round2(c.amount).toFixed(2),
        sharePct: total.gt(0)
          ? round2(mul(div(c.amount, total), 100)).toFixed(2)
          : "0.00",
      })),
  };
}

export interface StockValuationRow {
  productId: string;
  sku: string;
  productName: string;
  productNameBn: string | null;
  categoryName: string;
  baseUnitNameBn: string;
  stockQty: string;
  stockDisplay: string;
  avgCost: string;
  stockValue: string;
}

export interface StockValuationReport {
  rows: StockValuationRow[];
  totalValue: string;
  productCount: number;
}

export async function getStockValuation(
  prismaClient: typeof db = db,
): Promise<StockValuationReport> {
  const products = await prismaClient.product.findMany({
    where: { isActive: true },
    select: {
      id: true,
      sku: true,
      name: true,
      nameBn: true,
      stockQty: true,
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
    orderBy: { name: "asc" },
  });

  let totalValue = new Decimal(0);
  const rows: StockValuationRow[] = products
    .map((p) => {
      const val = round2(mul(p.stockQty, p.avgCost));
      totalValue = add(totalValue, val);
      return {
        productId: p.id,
        sku: p.sku,
        productName: p.name,
        productNameBn: p.nameBn,
        categoryName: p.category.name,
        baseUnitNameBn: p.baseUnit.nameBn,
        stockQty: toDec(p.stockQty).toString(),
        stockDisplay: formatStock(p.stockQty, p.productUnits, p.baseUnit),
        avgCost: round2(p.avgCost).toFixed(2),
        stockValue: val.toFixed(2),
      };
    })
    .sort((a, b) => Number(b.stockValue) - Number(a.stockValue));

  return {
    rows,
    totalValue: round2(totalValue).toFixed(2),
    productCount: rows.length,
  };
}

export async function getDues(): Promise<DuesOverviewData> {
  return getDuesOverview();
}

// ---------------------------------------------------------------------------
// 5. Trend (day | month)
// ---------------------------------------------------------------------------

export interface TrendBucketPoint {
  key: string;
  label: string;
  netSales: number;
  grossProfit: number;
  expenses: number;
  netProfit: number;
  netSalesStr: string;
  grossProfitStr: string;
  expensesStr: string;
  netProfitStr: string;
}

export async function getTrend(
  from: Date,
  to: Date,
  groupBy: "day" | "month",
  prismaClient: typeof db = db,
): Promise<TrendBucketPoint[]> {
  const months = enumerateYearMonthsInRange(from, to);

  // Build ordered bucket keys
  const keys: string[] =
    groupBy === "month"
      ? months
      : eachDayOfInterval({
          start: fromZonedTime(
            `${formatInTimeZone(from, DHAKA_TZ, "yyyy-MM-dd")}T12:00:00.000`,
            DHAKA_TZ,
          ),
          end: fromZonedTime(
            `${formatInTimeZone(to, DHAKA_TZ, "yyyy-MM-dd")}T12:00:00.000`,
            DHAKA_TZ,
          ),
        }).map((d) => formatInTimeZone(d, DHAKA_TZ, "yyyy-MM-dd"));

  const [sales, saleReturns, expenses, salaries, damages] = await Promise.all([
    prismaClient.sale.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: { date: true, total: true, costTotal: true },
    }),
    prismaClient.saleReturn.findMany({
      where: {
        sale: { status: "POSTED" },
        date: { gte: from, lte: to },
      },
      select: { date: true, total: true, costTotal: true },
    }),
    prismaClient.expense.findMany({
      where: { status: "POSTED", date: { gte: from, lte: to } },
      select: { date: true, amount: true },
    }),
    prismaClient.salaryPayment.findMany({
      where:
        groupBy === "month"
          ? { status: "POSTED", month: { in: months } }
          : { status: "POSTED", paidAt: { gte: from, lte: to } },
      select: { month: true, paidAt: true, basic: true, bonus: true, deduction: true },
    }),
    prismaClient.stockMovement.findMany({
      where: { type: "DAMAGE", date: { gte: from, lte: to } },
      select: { date: true, qtyBase: true, costPerBase: true, lossValue: true },
    }),
  ]);

  const bucketOf = (d: Date) =>
    formatInTimeZone(
      d,
      DHAKA_TZ,
      groupBy === "month" ? "yyyy-MM" : "yyyy-MM-dd",
    );

  const map = new Map<
    string,
    {
      netSales: Decimal;
      cogs: Decimal;
      expenses: Decimal;
    }
  >();
  for (const k of keys) {
    map.set(k, {
      netSales: new Decimal(0),
      cogs: new Decimal(0),
      expenses: new Decimal(0),
    });
  }

  for (const s of sales) {
    const b = map.get(bucketOf(s.date));
    if (!b) continue;
    b.netSales = add(b.netSales, s.total);
    b.cogs = add(b.cogs, s.costTotal);
  }
  for (const r of saleReturns) {
    const b = map.get(bucketOf(r.date));
    if (!b) continue;
    b.netSales = sub(b.netSales, r.total);
    b.cogs = sub(b.cogs, r.costTotal);
  }
  for (const e of expenses) {
    const b = map.get(bucketOf(e.date));
    if (!b) continue;
    b.expenses = add(b.expenses, e.amount);
  }
  for (const sal of salaries) {
    const k = groupBy === "month" ? sal.month : bucketOf(sal.paidAt);
    const b = map.get(k);
    if (!b) continue;
    const cost = round2(sub(add(sal.basic, sal.bonus), sal.deduction));
    b.expenses = add(b.expenses, cost);
  }
  for (const dmg of damages) {
    const b = map.get(bucketOf(dmg.date));
    if (!b) continue;
    const val =
      dmg.lossValue !== null && dmg.lossValue !== undefined
        ? round2(dmg.lossValue)
        : round2(mul(toDec(dmg.qtyBase).abs(), dmg.costPerBase));
    b.expenses = add(b.expenses, val);
  }

  return keys.map((k) => {
    const b = map.get(k)!;
    const netSales = round2(b.netSales);
    const grossProfit = round2(sub(netSales, round2(b.cogs)));
    const exp = round2(b.expenses);
    const netProfit = round2(sub(grossProfit, exp));

    const label =
      groupBy === "month"
        ? formatYearMonthBn(k)
        : formatShortDateBn(k);

    return {
      key: k,
      label,
      netSales: netSales.toNumber(),
      grossProfit: grossProfit.toNumber(),
      expenses: exp.toNumber(),
      netProfit: netProfit.toNumber(),
      netSalesStr: netSales.toFixed(2),
      grossProfitStr: grossProfit.toFixed(2),
      expensesStr: exp.toFixed(2),
      netProfitStr: netProfit.toFixed(2),
    };
  });
}

// ---------------------------------------------------------------------------
// 6. Dashboards (OWNER/MANAGER & CASHIER)
// ---------------------------------------------------------------------------

export interface OwnerDashboardData {
  todayNetSales: string;
  todayGrossProfit: string;
  monthNetProfit: string;
  cashBalance: string;
  totalReceivable: string;
  totalPayable: string;
  lowStockCount: number;
  trend30Days: TrendBucketPoint[];
  topProductsMonth: ProductSalesReportRow[];
  recentSales: DayClosingMemoRow[];
  pendingRecurring: RecurringExpenseItem[];
  currentMonth: string;
}

export async function getOwnerDashboardData(): Promise<OwnerDashboardData> {
  const now = dhakaNow();
  const today = dayRange(now);
  const year = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const month = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const thisMonth = monthRange(year, month);
  const currentMonth = currentDhakaYearMonth(now);
  const thirtyDaysStart = dayRange(subDays(now, 29)).start;
  const windowStart =
    thirtyDaysStart.getTime() < thisMonth.start.getTime()
      ? thirtyDaysStart
      : thisMonth.start;

  const trendKeys = eachDayOfInterval({
    start: fromZonedTime(
      `${formatInTimeZone(thirtyDaysStart, DHAKA_TZ, "yyyy-MM-dd")}T12:00:00.000`,
      DHAKA_TZ,
    ),
    end: fromZonedTime(
      `${formatInTimeZone(today.end, DHAKA_TZ, "yyyy-MM-dd")}T12:00:00.000`,
      DHAKA_TZ,
    ),
  }).map((d) => formatInTimeZone(d, DHAKA_TZ, "yyyy-MM-dd"));

  // Single consolidated batch (14 queries instead of 28) — feeds today P&L, month P&L, and 30d trend from shared scans
  const [
    salesWindow,
    returnsWindow,
    expensesWindow,
    salariesWindow,
    damagesWindow,
    cashAgg,
    customerDueAgg,
    supplierDueAgg,
    lowStockCount,
    monthProducts,
    recentSalesRows,
    pendingRecurring,
  ] = await Promise.all([
    db.sale.findMany({
      where: { status: "POSTED", date: { gte: windowStart, lte: today.end } },
      select: { date: true, total: true, costTotal: true },
    }),
    db.saleReturn.findMany({
      where: {
        sale: { status: "POSTED" },
        date: { gte: windowStart, lte: today.end },
      },
      select: { date: true, total: true, costTotal: true },
    }),
    db.expense.findMany({
      where: { status: "POSTED", date: { gte: windowStart, lte: today.end } },
      select: { date: true, amount: true },
    }),
    db.salaryPayment.findMany({
      where: {
        status: "POSTED",
        OR: [
          { month: currentMonth },
          { paidAt: { gte: thirtyDaysStart, lte: today.end } },
        ],
      },
      select: { month: true, paidAt: true, basic: true, bonus: true, deduction: true },
    }),
    db.stockMovement.findMany({
      where: { type: "DAMAGE", date: { gte: windowStart, lte: today.end } },
      select: { date: true, qtyBase: true, costPerBase: true, lossValue: true },
    }),
    db.account.aggregate({
      where: { type: "CASH", isActive: true },
      _sum: { balance: true },
    }),
    db.customer.aggregate({
      where: { isWalkIn: false, balance: { gt: 0 } },
      _sum: { balance: true },
    }),
    db.supplier.aggregate({
      where: { balance: { gt: 0 } },
      _sum: { balance: true },
    }),
    db.product.count({
      where: {
        isActive: true,
        stockQty: { lte: db.product.fields.minStock },
      },
    }),
    getSalesByProduct(thisMonth.start, thisMonth.end),
    db.sale.findMany({
      where: { status: "POSTED" },
      select: {
        id: true,
        invoiceNo: true,
        date: true,
        total: true,
        paid: true,
        due: true,
        customer: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 10,
    }),
    getPendingRecurringExpenses(currentMonth),
  ]);

  const todayStartMs = today.start.getTime();
  const todayEndMs = today.end.getTime();
  const monthStartMs = thisMonth.start.getTime();
  const monthEndMs = thisMonth.end.getTime();
  const thirtyStartMs = thirtyDaysStart.getTime();

  const trendMap = new Map<
    string,
    { netSales: Decimal; cogs: Decimal; expenses: Decimal }
  >();
  for (const k of trendKeys) {
    trendMap.set(k, {
      netSales: new Decimal(0),
      cogs: new Decimal(0),
      expenses: new Decimal(0),
    });
  }

  let todayGrossSales = new Decimal(0);
  let todaySaleCost = new Decimal(0);
  let monthGrossSales = new Decimal(0);
  let monthSaleCost = new Decimal(0);

  for (const s of salesWindow) {
    const ms = s.date.getTime();
    if (ms >= todayStartMs && ms <= todayEndMs) {
      todayGrossSales = add(todayGrossSales, s.total);
      todaySaleCost = add(todaySaleCost, s.costTotal);
    }
    if (ms >= monthStartMs && ms <= monthEndMs) {
      monthGrossSales = add(monthGrossSales, s.total);
      monthSaleCost = add(monthSaleCost, s.costTotal);
    }
    if (ms >= thirtyStartMs && ms <= todayEndMs) {
      const b = trendMap.get(formatInTimeZone(s.date, DHAKA_TZ, "yyyy-MM-dd"));
      if (b) {
        b.netSales = add(b.netSales, s.total);
        b.cogs = add(b.cogs, s.costTotal);
      }
    }
  }

  let todayReturns = new Decimal(0);
  let todayReturnCost = new Decimal(0);
  let monthReturns = new Decimal(0);
  let monthReturnCost = new Decimal(0);

  for (const r of returnsWindow) {
    const ms = r.date.getTime();
    if (ms >= todayStartMs && ms <= todayEndMs) {
      todayReturns = add(todayReturns, r.total);
      todayReturnCost = add(todayReturnCost, r.costTotal);
    }
    if (ms >= monthStartMs && ms <= monthEndMs) {
      monthReturns = add(monthReturns, r.total);
      monthReturnCost = add(monthReturnCost, r.costTotal);
    }
    if (ms >= thirtyStartMs && ms <= todayEndMs) {
      const b = trendMap.get(formatInTimeZone(r.date, DHAKA_TZ, "yyyy-MM-dd"));
      if (b) {
        b.netSales = sub(b.netSales, r.total);
        b.cogs = sub(b.cogs, r.costTotal);
      }
    }
  }

  let monthOperatingExpenses = new Decimal(0);
  for (const e of expensesWindow) {
    const ms = e.date.getTime();
    if (ms >= monthStartMs && ms <= monthEndMs) {
      monthOperatingExpenses = add(monthOperatingExpenses, e.amount);
    }
    if (ms >= thirtyStartMs && ms <= todayEndMs) {
      const b = trendMap.get(formatInTimeZone(e.date, DHAKA_TZ, "yyyy-MM-dd"));
      if (b) {
        b.expenses = add(b.expenses, e.amount);
      }
    }
  }

  let monthSalaryExpense = new Decimal(0);
  for (const sal of salariesWindow) {
    const cost = round2(sub(add(sal.basic, sal.bonus), sal.deduction));
    if (sal.month === currentMonth) {
      monthSalaryExpense = add(monthSalaryExpense, cost);
    }
    const paidMs = sal.paidAt.getTime();
    if (paidMs >= thirtyStartMs && paidMs <= todayEndMs) {
      const b = trendMap.get(
        formatInTimeZone(sal.paidAt, DHAKA_TZ, "yyyy-MM-dd"),
      );
      if (b) {
        b.expenses = add(b.expenses, cost);
      }
    }
  }

  let monthStockLoss = new Decimal(0);
  for (const dmg of damagesWindow) {
    const val =
      dmg.lossValue !== null && dmg.lossValue !== undefined
        ? round2(dmg.lossValue)
        : round2(mul(toDec(dmg.qtyBase).abs(), dmg.costPerBase));
    const ms = dmg.date.getTime();
    if (ms >= monthStartMs && ms <= monthEndMs) {
      monthStockLoss = add(monthStockLoss, val);
    }
    if (ms >= thirtyStartMs && ms <= todayEndMs) {
      const b = trendMap.get(
        formatInTimeZone(dmg.date, DHAKA_TZ, "yyyy-MM-dd"),
      );
      if (b) {
        b.expenses = add(b.expenses, val);
      }
    }
  }

  const todayNetSales = round2(sub(round2(todayGrossSales), round2(todayReturns)));
  const todayCogs = round2(sub(round2(todaySaleCost), round2(todayReturnCost)));
  const todayGrossProfit = round2(sub(todayNetSales, todayCogs));

  const monthNetSales = round2(sub(round2(monthGrossSales), round2(monthReturns)));
  const monthCogs = round2(sub(round2(monthSaleCost), round2(monthReturnCost)));
  const monthGrossProfit = round2(sub(monthNetSales, monthCogs));
  const monthTotalExp = round2(
    add(
      add(round2(monthOperatingExpenses), round2(monthSalaryExpense)),
      round2(monthStockLoss),
    ),
  );
  const monthNetProfit = round2(sub(monthGrossProfit, monthTotalExp));

  const trend30Days: TrendBucketPoint[] = trendKeys.map((k) => {
    const b = trendMap.get(k)!;
    const netSales = round2(b.netSales);
    const grossProfit = round2(sub(netSales, round2(b.cogs)));
    const exp = round2(b.expenses);
    const netProfit = round2(sub(grossProfit, exp));
    return {
      key: k,
      label: formatShortDateBn(k),
      netSales: netSales.toNumber(),
      grossProfit: grossProfit.toNumber(),
      expenses: exp.toNumber(),
      netProfit: netProfit.toNumber(),
      netSalesStr: netSales.toFixed(2),
      grossProfitStr: grossProfit.toFixed(2),
      expensesStr: exp.toFixed(2),
      netProfitStr: netProfit.toFixed(2),
    };
  });

  return {
    todayNetSales: todayNetSales.toFixed(2),
    todayGrossProfit: todayGrossProfit.toFixed(2),
    monthNetProfit: monthNetProfit.toFixed(2),
    cashBalance: round2(cashAgg._sum.balance ?? 0).toFixed(2),
    totalReceivable: round2(customerDueAgg._sum.balance ?? 0).toFixed(2),
    totalPayable: round2(supplierDueAgg._sum.balance ?? 0).toFixed(2),
    lowStockCount,
    trend30Days,
    topProductsMonth: monthProducts.slice(0, 5),
    recentSales: recentSalesRows.map((s) => ({
      id: s.id,
      invoiceNo: s.invoiceNo,
      date: s.date.toISOString(),
      customerName: s.customer.name,
      cashierName: s.createdBy.name,
      total: round2(s.total).toFixed(2),
      paid: round2(s.paid).toFixed(2),
      due: round2(s.due).toFixed(2),
    })),
    pendingRecurring,
    currentMonth,
  };
}

export interface CashierDashboardData {
  todaySalesCount: number;
  todaySalesTotal: string;
  todayPaidTotal: string;
  todayDueTotal: string;
  recentOwnSales: Array<{
    id: string;
    invoiceNo: string;
    date: string;
    customerName: string;
    total: string;
    paid: string;
    due: string;
  }>;
}

/**
 * Restricted dashboard for CASHIER: shows ONLY today's own sales summary (no cost/profit).
 */
export async function getCashierDashboardData(
  userId: string,
): Promise<CashierDashboardData> {
  const today = dayRange(dhakaNow());

  const [agg, recent] = await Promise.all([
    db.sale.aggregate({
      where: {
        createdById: userId,
        status: "POSTED",
        date: { gte: today.start, lte: today.end },
      },
      _count: { id: true },
      _sum: { total: true, paid: true, due: true },
    }),
    db.sale.findMany({
      where: {
        createdById: userId,
        status: "POSTED",
        date: { gte: today.start, lte: today.end },
      },
      include: { customer: { select: { name: true } } },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 8,
    }),
  ]);

  return {
    todaySalesCount: agg._count.id,
    todaySalesTotal: round2(agg._sum.total ?? 0).toFixed(2),
    todayPaidTotal: round2(agg._sum.paid ?? 0).toFixed(2),
    todayDueTotal: round2(agg._sum.due ?? 0).toFixed(2),
    recentOwnSales: recent.map((s) => ({
      id: s.id,
      invoiceNo: s.invoiceNo,
      date: s.date.toISOString(),
      customerName: s.customer.name,
      total: round2(s.total).toFixed(2),
      paid: round2(s.paid).toFixed(2),
      due: round2(s.due).toFixed(2),
    })),
  };
}
