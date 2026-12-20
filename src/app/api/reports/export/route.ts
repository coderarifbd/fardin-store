import { NextResponse, type NextRequest } from "next/server";
import type ExcelJS from "exceljs";
import { formatInTimeZone } from "date-fns-tz";
import { getCurrentUser } from "@/lib/auth-helpers";
import {
  dayRange,
  DHAKA_TZ,
  dhakaNow,
  fiscalYearRange,
  formatDateBn,
  monthRange,
} from "@/lib/dates";
import {
  getCashFlow,
  getDayClosing,
  getDues,
  getExpensesByCategory,
  getProfitAndLoss,
  getPurchasesBySupplier,
  getSalesByCashier,
  getSalesByCustomer,
  getSalesByProduct,
  getStockValuation,
  getTrend,
} from "@/lib/services/report";
import { getFullSettings, getShopInfo } from "@/lib/services/setting";

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const YEAR_RE = /^\d{4}$/;

function resolveRangeFromParams(
  sp: URLSearchParams,
  fiscalStartMonth: number,
) {
  const now = dhakaNow();
  const curYmd = formatInTimeZone(now, DHAKA_TZ, "yyyy-MM-dd");
  const curYear = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const curMonth = Number(formatInTimeZone(now, DHAKA_TZ, "M"));

  const tab = sp.get("tab") ?? "daily";
  const fromParam = sp.get("from") ?? "";
  const toParam = sp.get("to") ?? "";
  const dateParam = sp.get("date") ?? curYmd;
  const monthParam =
    sp.get("month") ?? `${curYear}-${String(curMonth).padStart(2, "0")}`;
  const yearParam = sp.get("year") ?? String(curYear);

  if (YMD_RE.test(fromParam) && YMD_RE.test(toParam)) {
    return {
      tab,
      dateYmd: YMD_RE.test(dateParam) ? dateParam : curYmd,
      monthYm: YM_RE.test(monthParam)
        ? monthParam
        : `${curYear}-${String(curMonth).padStart(2, "0")}`,
      yearNum: YEAR_RE.test(yearParam) ? Number(yearParam) : curYear,
      from: dayRange(fromParam).start,
      to: dayRange(toParam).end,
      label: `${fromParam} থেকে ${toParam}`,
    };
  }

  if (tab === "daily") {
    const d = YMD_RE.test(dateParam) ? dateParam : curYmd;
    const r = dayRange(d);
    return {
      tab,
      dateYmd: d,
      monthYm: d.slice(0, 7),
      yearNum: Number(d.slice(0, 4)),
      from: r.start,
      to: r.end,
      label: d,
    };
  }

  if (tab === "monthly") {
    const ym = YM_RE.test(monthParam)
      ? monthParam
      : `${curYear}-${String(curMonth).padStart(2, "0")}`;
    const [y, m] = ym.split("-").map(Number);
    const r = monthRange(y, m);
    return {
      tab,
      dateYmd: curYmd,
      monthYm: ym,
      yearNum: y,
      from: r.start,
      to: r.end,
      label: ym,
    };
  }

  if (tab === "yearly") {
    const y = YEAR_RE.test(yearParam) ? Number(yearParam) : curYear;
    const r = fiscalYearRange(y, fiscalStartMonth);
    return {
      tab,
      dateYmd: curYmd,
      monthYm: `${y}-${String(fiscalStartMonth).padStart(2, "0")}`,
      yearNum: y,
      from: r.start,
      to: r.end,
      label: fiscalStartMonth === 1 ? String(y) : `${y}-${y + 1}`,
    };
  }

  const def = monthRange(curYear, curMonth);
  return {
    tab,
    dateYmd: curYmd,
    monthYm: `${curYear}-${String(curMonth).padStart(2, "0")}`,
    yearNum: curYear,
    from: def.start,
    to: def.end,
    label: `${formatInTimeZone(def.start, DHAKA_TZ, "yyyy-MM-dd")} থেকে ${formatInTimeZone(def.end, DHAKA_TZ, "yyyy-MM-dd")}`,
  };
}

function addSheetHeader(
  ws: ExcelJS.Worksheet,
  shopName: string,
  title: string,
  subtitle: string,
  columns: Array<{ header: string; key: string; width: number; numFmt?: string }>,
) {
  ws.addRow([shopName]);
  ws.getRow(1).font = { bold: true, size: 14 };
  ws.addRow([`${title} — ${subtitle}`]);
  ws.getRow(2).font = { italic: true, size: 11 };
  ws.addRow([]);

  const headerRow = ws.addRow(columns.map((c) => c.header));
  headerRow.font = { bold: true };
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFEFEFEF" },
    };
    cell.border = {
      top: { style: "thin" },
      bottom: { style: "thin" },
      left: { style: "thin" },
      right: { style: "thin" },
    };
  });

  columns.forEach((col, i) => {
    const excelCol = ws.getColumn(i + 1);
    excelCol.width = col.width;
    if (col.numFmt) {
      excelCol.numFmt = col.numFmt;
    }
  });
}

function n(val: string | number): number {
  return Number(val) || 0;
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "OWNER" && user.role !== "MANAGER")) {
    return NextResponse.json(
      { error: "অনুমতি নেই" },
      { status: 403 },
    );
  }

  const sp = req.nextUrl.searchParams;
  const [shop, fullSettings] = await Promise.all([
    getShopInfo(),
    getFullSettings(),
  ]);
  const ctx = resolveRangeFromParams(sp, fullSettings.fiscalYearStartMonth);

  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = shop.shopName;
  wb.created = new Date();

  const MONEY_FMT = "#,##0.00";
  const INT_FMT = "#,##0";

  if (ctx.tab === "daily") {
    const [closing, pnl] = await Promise.all([
      getDayClosing(ctx.dateYmd),
      getProfitAndLoss(ctx.from, ctx.to),
    ]);

    const ws1 = wb.addWorksheet("দৈনিক হিসাব");
    addSheetHeader(ws1, shop.shopName, "দৈনিক ক্লোজিং ও লাভ-ক্ষতি", ctx.label, [
      { header: "বিবরণ", key: "label", width: 34 },
      { header: "টাকা (BDT)", key: "amount", width: 18, numFmt: MONEY_FMT },
    ]);
    ws1.addRow(["মোট মেমো সংখ্যা", closing.salesCount]);
    ws1.getRow(ws1.rowCount).getCell(2).numFmt = INT_FMT;
    ws1.addRow(["মোট বিক্রয় (Gross Sales)", n(pnl.grossSales)]);
    ws1.addRow(["বিক্রয় ফেরত", n(pnl.saleReturns)]);
    ws1.addRow(["নিট বিক্রয় (Net Sales)", n(pnl.netSales)]);
    ws1.addRow(["নগদ আদায় (বিক্রয়)", n(closing.cashSales)]);
    ws1.addRow(["বাকি বিক্রয়", n(closing.dueSales)]);
    ws1.addRow(["বাকি আদায়", n(closing.dueCollected)]);
    ws1.addRow(["নগদ রিফান্ড", n(closing.refunds)]);
    ws1.addRow(["সাপ্লায়ার পরিশোধ", n(closing.supplierPayments)]);
    ws1.addRow(["খরচ (Operating Expenses)", n(pnl.operatingExpenses)]);
    ws1.addRow(["বেতন প্রদান", n(closing.salaryPaid)]);
    ws1.addRow(["অগ্রিম প্রদান", n(closing.advancePaid)]);
    ws1.addRow(["পণ্য ব্যয় (COGS)", n(pnl.cogs)]);
    ws1.addRow(["মোট লাভ (Gross Profit)", n(pnl.grossProfit)]);
    ws1.addRow(["স্টক ক্ষতি (Damage Loss)", n(pnl.stockLoss)]);
    ws1.addRow(["নিট লাভ (Net Profit)", n(pnl.netProfit)]);
    ws1.addRow(["ক্যাশ ড্রয়ারে প্রত্যাশিত নগদ", n(closing.expectedCashInDrawer)]);

    const ws2 = wb.addWorksheet("দিনের মেমো");
    addSheetHeader(ws2, shop.shopName, "দিনের বিক্রয় মেমো", ctx.label, [
      { header: "মেমো নং", key: "inv", width: 20 },
      { header: "কাস্টমার", key: "cust", width: 24 },
      { header: "ক্যাশিয়ার", key: "cashier", width: 18 },
      { header: "মোট", key: "total", width: 15, numFmt: MONEY_FMT },
      { header: "আদায়", key: "paid", width: 15, numFmt: MONEY_FMT },
      { header: "বাকি", key: "due", width: 15, numFmt: MONEY_FMT },
    ]);
    for (const m of closing.memos) {
      ws2.addRow([m.invoiceNo, m.customerName, m.cashierName, n(m.total), n(m.paid), n(m.due)]);
    }
  } else if (ctx.tab === "monthly" || ctx.tab === "yearly") {
    const groupBy = ctx.tab === "yearly" ? "month" : "day";
    const [pnl, trend] = await Promise.all([
      getProfitAndLoss(ctx.from, ctx.to),
      getTrend(ctx.from, ctx.to, groupBy),
    ]);

    const ws1 = wb.addWorksheet("লাভ-ক্ষতি");
    addSheetHeader(
      ws1,
      shop.shopName,
      ctx.tab === "yearly" ? "বার্ষিক লাভ-ক্ষতি" : "মাসিক লাভ-ক্ষতি",
      ctx.label,
      [
        { header: "বিবরণ", key: "label", width: 34 },
        { header: "টাকা (BDT)", key: "amount", width: 18, numFmt: MONEY_FMT },
      ],
    );
    ws1.addRow(["মোট বিক্রয় (Gross Sales)", n(pnl.grossSales)]);
    ws1.addRow(["বিক্রয় ফেরত", n(pnl.saleReturns)]);
    ws1.addRow(["নিট বিক্রয় (Net Sales)", n(pnl.netSales)]);
    ws1.addRow(["পণ্য ব্যয় (COGS)", n(pnl.cogs)]);
    ws1.addRow(["মোট লাভ (Gross Profit)", n(pnl.grossProfit)]);
    ws1.addRow(["পরিচালন খরচ", n(pnl.operatingExpenses)]);
    ws1.addRow(["বেতন খরচ", n(pnl.salaryExpense)]);
    ws1.addRow(["নষ্ট পণ্যের ক্ষতি", n(pnl.stockLoss)]);
    ws1.addRow(["নিট লাভ (Net Profit)", n(pnl.netProfit)]);

    const ws2 = wb.addWorksheet(ctx.tab === "yearly" ? "মাসভিত্তিক" : "দিনভিত্তিক");
    addSheetHeader(
      ws2,
      shop.shopName,
      ctx.tab === "yearly" ? "মাসভিত্তিক সারসংক্ষেপ" : "দিনভিত্তিক সারসংক্ষেপ",
      ctx.label,
      [
        { header: ctx.tab === "yearly" ? "মাস" : "তারিখ", key: "key", width: 18 },
        { header: "নিট বিক্রয়", key: "netSales", width: 16, numFmt: MONEY_FMT },
        { header: "মোট লাভ", key: "grossProfit", width: 16, numFmt: MONEY_FMT },
        { header: "খরচ ও বেতন", key: "expenses", width: 16, numFmt: MONEY_FMT },
        { header: "নিট লাভ", key: "netProfit", width: 16, numFmt: MONEY_FMT },
      ],
    );
    for (const pt of trend) {
      ws2.addRow([pt.key, pt.netSales, pt.grossProfit, pt.expenses, pt.netProfit]);
    }
  } else if (ctx.tab === "products") {
    const rows = await getSalesByProduct(ctx.from, ctx.to);
    const ws = wb.addWorksheet("পণ্যভিত্তিক বিক্রয়");
    addSheetHeader(ws, shop.shopName, "পণ্যভিত্তিক বিক্রয় রিপোর্ট", ctx.label, [
      { header: "SKU", key: "sku", width: 14 },
      { header: "পণ্য", key: "name", width: 28 },
      { header: "বিক্রিত পরিমাণ", key: "qtyDisp", width: 22 },
      { header: "বেস পরিমাণ", key: "qtyBase", width: 14, numFmt: "#,##0.000" },
      { header: "নিট বিক্রয়", key: "netSales", width: 16, numFmt: MONEY_FMT },
      { header: "ক্রয় খরচ", key: "cost", width: 16, numFmt: MONEY_FMT },
      { header: "লাভ", key: "profit", width: 16, numFmt: MONEY_FMT },
      { header: "মার্জিন (%)", key: "margin", width: 14, numFmt: MONEY_FMT },
    ]);
    for (const r of rows) {
      ws.addRow([
        r.sku,
        r.productNameBn || r.productName,
        r.qtyDisplay,
        n(r.qtyBase),
        n(r.netSales),
        n(r.cost),
        n(r.profit),
        n(r.marginPct),
      ]);
    }
  } else if (ctx.tab === "customers") {
    const rows = await getSalesByCustomer(ctx.from, ctx.to);
    const ws = wb.addWorksheet("কাস্টমারভিত্তিক");
    addSheetHeader(ws, shop.shopName, "কাস্টমারভিত্তিক বিক্রয়", ctx.label, [
      { header: "কাস্টমার", key: "name", width: 26 },
      { header: "ফোন", key: "phone", width: 16 },
      { header: "মেমো", key: "cnt", width: 10, numFmt: INT_FMT },
      { header: "মোট বিক্রয়", key: "gross", width: 16, numFmt: MONEY_FMT },
      { header: "ফেরত", key: "ret", width: 14, numFmt: MONEY_FMT },
      { header: "নিট বিক্রয়", key: "net", width: 16, numFmt: MONEY_FMT },
      { header: "আদায়", key: "paid", width: 16, numFmt: MONEY_FMT },
      { header: "বাকি", key: "due", width: 16, numFmt: MONEY_FMT },
      { header: "লাভ", key: "profit", width: 16, numFmt: MONEY_FMT },
    ]);
    for (const r of rows) {
      ws.addRow([
        r.customerName,
        r.phone ?? "",
        r.invoiceCount,
        n(r.grossSales),
        n(r.returns),
        n(r.netSales),
        n(r.paid),
        n(r.due),
        n(r.profit),
      ]);
    }
  } else if (ctx.tab === "cashiers") {
    const rows = await getSalesByCashier(ctx.from, ctx.to);
    const ws = wb.addWorksheet("ক্যাশিয়ারভিত্তিক");
    addSheetHeader(ws, shop.shopName, "ক্যাশিয়ারভিত্তিক বিক্রয়", ctx.label, [
      { header: "ক্যাশিয়ার", key: "name", width: 26 },
      { header: "মেমো সংখ্যা", key: "cnt", width: 14, numFmt: INT_FMT },
      { header: "মোট বিক্রয়", key: "gross", width: 16, numFmt: MONEY_FMT },
      { header: "ফেরত", key: "ret", width: 14, numFmt: MONEY_FMT },
      { header: "নিট বিক্রয়", key: "net", width: 16, numFmt: MONEY_FMT },
      { header: "লাভ", key: "profit", width: 16, numFmt: MONEY_FMT },
    ]);
    for (const r of rows) {
      ws.addRow([
        r.cashierName,
        r.invoiceCount,
        n(r.grossSales),
        n(r.returns),
        n(r.netSales),
        n(r.profit),
      ]);
    }
  } else if (ctx.tab === "suppliers") {
    const rows = await getPurchasesBySupplier(ctx.from, ctx.to);
    const ws = wb.addWorksheet("সাপ্লায়ারভিত্তিক ক্রয়");
    addSheetHeader(ws, shop.shopName, "সাপ্লায়ারভিত্তিক ক্রয়", ctx.label, [
      { header: "সাপ্লায়ার", key: "name", width: 26 },
      { header: "ফোন", key: "phone", width: 16 },
      { header: "ইনভয়েস", key: "cnt", width: 12, numFmt: INT_FMT },
      { header: "মোট ক্রয়", key: "gross", width: 16, numFmt: MONEY_FMT },
      { header: "ফেরত", key: "ret", width: 14, numFmt: MONEY_FMT },
      { header: "নিট ক্রয়", key: "net", width: 16, numFmt: MONEY_FMT },
      { header: "পরিশোধ", key: "paid", width: 16, numFmt: MONEY_FMT },
      { header: "বাকি", key: "due", width: 16, numFmt: MONEY_FMT },
    ]);
    for (const r of rows) {
      ws.addRow([
        r.supplierName,
        r.phone ?? "",
        r.invoiceCount,
        n(r.grossPurchases),
        n(r.returns),
        n(r.netPurchases),
        n(r.paid),
        n(r.due),
      ]);
    }
  } else if (ctx.tab === "expenses") {
    const exp = await getExpensesByCategory(ctx.from, ctx.to);
    const ws = wb.addWorksheet("খরচ রিপোর্ট");
    addSheetHeader(ws, shop.shopName, "খাতভিত্তিক খরচ রিপোর্ট", ctx.label, [
      { header: "খাত", key: "cat", width: 28 },
      { header: "এন্ট্রি সংখ্যা", key: "cnt", width: 14, numFmt: INT_FMT },
      { header: "মোট টাকা", key: "amt", width: 18, numFmt: MONEY_FMT },
      { header: "শতকরা (%)", key: "pct", width: 14, numFmt: MONEY_FMT },
    ]);
    for (const r of exp.rows) {
      ws.addRow([r.categoryName, r.count, n(r.amount), n(r.sharePct)]);
    }
    ws.addRow(["সর্বমোট", "", n(exp.total), 100]);
  } else if (ctx.tab === "stock") {
    const stock = await getStockValuation();
    const ws = wb.addWorksheet("স্টক ভ্যালু");
    addSheetHeader(ws, shop.shopName, "স্টক মূল্যায়ন রিপোর্ট", ctx.dateYmd, [
      { header: "SKU", key: "sku", width: 14 },
      { header: "পণ্য", key: "name", width: 28 },
      { header: "ক্যাটাগরি", key: "cat", width: 20 },
      { header: "স্টক", key: "disp", width: 22 },
      { header: "বেস পরিমাণ", key: "qty", width: 14, numFmt: "#,##0.000" },
      { header: "গড় ক্রয়মূল্য", key: "avg", width: 16, numFmt: MONEY_FMT },
      { header: "মোট মূল্য", key: "val", width: 18, numFmt: MONEY_FMT },
    ]);
    for (const r of stock.rows) {
      ws.addRow([
        r.sku,
        r.productNameBn || r.productName,
        r.categoryName,
        r.stockDisplay,
        n(r.stockQty),
        n(r.avgCost),
        n(r.stockValue),
      ]);
    }
    ws.addRow(["", "সর্বমোট স্টক মূল্য", "", "", "", "", n(stock.totalValue)]);
  } else if (ctx.tab === "dues") {
    const dues = await getDues();
    const ws1 = wb.addWorksheet("কাস্টমার পাওনা");
    addSheetHeader(ws1, shop.shopName, "কাস্টমারের কাছে পাওনা", ctx.dateYmd, [
      { header: "কাস্টমার", key: "name", width: 26 },
      { header: "ফোন", key: "phone", width: 16 },
      { header: "মোট বাকি", key: "bal", width: 16, numFmt: MONEY_FMT },
      { header: "পুরাতন বাকির তারিখ", key: "date", width: 18 },
      { header: "বয়স", key: "age", width: 14 },
    ]);
    for (const c of dues.customers) {
      ws1.addRow([
        c.name,
        c.phone ?? "",
        n(c.balance),
        formatDateBn(c.oldestDueDate),
        c.ageBucketLabelBn,
      ]);
    }

    const ws2 = wb.addWorksheet("সাপ্লায়ার দেনা");
    addSheetHeader(ws2, shop.shopName, "সাপ্লায়ারকে দেনা", ctx.dateYmd, [
      { header: "সাপ্লায়ার", key: "name", width: 26 },
      { header: "ফোন", key: "phone", width: 16 },
      { header: "মোট দেনা", key: "bal", width: 16, numFmt: MONEY_FMT },
      { header: "পুরাতন বাকির তারিখ", key: "date", width: 18 },
      { header: "বয়স", key: "age", width: 14 },
    ]);
    for (const s of dues.suppliers) {
      ws2.addRow([
        s.name,
        s.phone ?? "",
        n(s.balance),
        formatDateBn(s.oldestDueDate),
        s.ageBucketLabelBn,
      ]);
    }
  } else {
    const cf = await getCashFlow(ctx.from, ctx.to);
    const ws = wb.addWorksheet("ক্যাশ ফ্লো");
    addSheetHeader(ws, shop.shopName, "ক্যাশ ফ্লো রিপোর্ট", ctx.label, [
      { header: "অ্যাকাউন্ট", key: "acc", width: 24 },
      { header: "শুরুর ব্যালেন্স", key: "open", width: 16, numFmt: MONEY_FMT },
      { header: "মোট জমা (IN)", key: "in", width: 16, numFmt: MONEY_FMT },
      { header: "মোট প্রদান (OUT)", key: "out", width: 16, numFmt: MONEY_FMT },
      { header: "সমাপনী ব্যালেন্স", key: "close", width: 16, numFmt: MONEY_FMT },
    ]);
    for (const a of cf.accounts) {
      ws.addRow([
        a.accountName,
        n(a.openingBalance),
        n(a.totalIn),
        n(a.totalOut),
        n(a.closingBalance),
      ]);
    }
    ws.addRow([
      "সর্বমোট",
      n(cf.totalOpening),
      n(cf.totalIn),
      n(cf.totalOut),
      n(cf.totalClosing),
    ]);
  }

  const buffer = await wb.xlsx.writeBuffer();
  const safeFile = `fardin-store-${ctx.tab}-${ctx.dateYmd}.xlsx`;

  return new NextResponse(Buffer.from(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${safeFile}"`,
      "Cache-Control": "no-store",
    },
  });
}
