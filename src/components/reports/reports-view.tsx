"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calendar, Download, Printer } from "lucide-react";
import { PrintDocument } from "@/components/print/print-document";
import { Button } from "@/components/ui/button";

const TrendLineChart = dynamic(
  () =>
    import("@/components/reports/report-charts").then(
      (mod) => mod.TrendLineChart,
    ),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg bg-muted" />,
  },
);

const YearlyBarChart = dynamic(
  () =>
    import("@/components/reports/report-charts").then(
      (mod) => mod.YearlyBarChart,
    ),
  {
    ssr: false,
    loading: () => <div className="h-72 animate-pulse rounded-lg bg-muted" />,
  },
);
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { formatDateBn } from "@/lib/dates";
import { formatYearMonthBn } from "@/lib/employee-labels";
import { formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import type { DuesOverviewData } from "@/lib/services/payments";
import type {
  CashFlowReport,
  CashierSalesReportRow,
  CustomerSalesReportRow,
  DayClosingReport,
  ExpenseCategorySummaryRow,
  ProductSalesReportRow,
  ProfitAndLossReport,
  StockValuationReport,
  SupplierPurchasesReportRow,
  TrendBucketPoint,
} from "@/lib/services/report";
import type { ShopInfo } from "@/lib/services/setting";
import { cn } from "@/lib/utils";

export type ReportTabKey =
  | "daily"
  | "monthly"
  | "yearly"
  | "products"
  | "customers"
  | "cashiers"
  | "suppliers"
  | "expenses"
  | "stock"
  | "dues"
  | "cashflow";

const REPORT_TABS: ReadonlyArray<{ key: ReportTabKey; label: string }> = [
  { key: "daily", label: "দৈনিক" },
  { key: "monthly", label: "মাসিক" },
  { key: "yearly", label: "বার্ষিক" },
  { key: "products", label: "পণ্যভিত্তিক বিক্রয়" },
  { key: "customers", label: "কাস্টমারভিত্তিক" },
  { key: "cashiers", label: "ক্যাশিয়ারভিত্তিক" },
  { key: "suppliers", label: "সাপ্লায়ারভিত্তিক ক্রয়" },
  { key: "expenses", label: "খরচ" },
  { key: "stock", label: "স্টক ভ্যালু" },
  { key: "dues", label: "বাকি" },
  { key: "cashflow", label: "ক্যাশ ফ্লো" },
];

export interface ReportsPayload {
  tab: ReportTabKey;
  titleBn: string;
  rangeLabelBn: string;
  exportQuery: string;
  filters: {
    date: string;
    month: string;
    year: string;
    from: string;
    to: string;
  };
  pnl?: ProfitAndLossReport;
  dayClosing?: DayClosingReport;
  trend?: TrendBucketPoint[];
  products?: ProductSalesReportRow[];
  customers?: CustomerSalesReportRow[];
  cashiers?: CashierSalesReportRow[];
  suppliers?: SupplierPurchasesReportRow[];
  expenses?: { total: string; rows: ExpenseCategorySummaryRow[] };
  stock?: StockValuationReport;
  dues?: DuesOverviewData;
  cashFlow?: CashFlowReport;
}

function PnLStatementTable({ pnl }: { pnl: ProfitAndLossReport }) {
  const netProfitDec = toDec(pnl.netProfit);
  return (
    <div className="space-y-3">
      <table className="w-full border-collapse border border-black text-sm">
        <thead>
          <tr className="border-b-2 border-black">
            <th className="border border-black px-3 py-1.5 text-left font-semibold">
              আয়-ব্যয় বিবরণী (Profit &amp; Loss)
            </th>
            <th className="border border-black px-3 py-1.5 text-right font-semibold">
              টাকা
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td className="border border-black px-3 py-1.5">
              মোট বিক্রয় (Gross Sales)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              {formatBDTBn(pnl.grossSales)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5">
              বাদ: বিক্রয় ফেরত (Sale Returns)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              −{formatBDTBn(pnl.saleReturns)}
            </td>
          </tr>
          <tr className="font-semibold">
            <td className="border border-black px-3 py-1.5">
              নিট বিক্রয় (Net Sales)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              {formatBDTBn(pnl.netSales)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5">
              বাদ: বিক্রিত পণ্যের ক্রয়মূল্য (COGS)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              −{formatBDTBn(pnl.cogs)}
            </td>
          </tr>
          <tr className="font-bold">
            <td className="border border-black px-3 py-1.5">
              মোট লাভ (Gross Profit • মার্জিন:{" "}
              {toBanglaDigits(pnl.grossMarginPct)}%)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              {formatBDTBn(pnl.grossProfit)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5">
              বাদ: পরিচালন খরচ (Operating Expenses)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              −{formatBDTBn(pnl.operatingExpenses)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5">
              বাদ: কর্মচারী বেতন (Salary Expense)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              −{formatBDTBn(pnl.salaryExpense)}
            </td>
          </tr>
          <tr>
            <td className="border border-black px-3 py-1.5">
              বাদ: নষ্ট/হারানো পণ্যের ক্ষতি (Stock Loss)
            </td>
            <td className="border border-black px-3 py-1.5 text-right tabular-nums">
              −{formatBDTBn(pnl.stockLoss)}
            </td>
          </tr>
          <tr className="border-t-2 border-black text-base font-bold">
            <td className="border border-black px-3 py-2">
              নিট লাভ / ক্ষতি (Net Profit)
            </td>
            <td
              className={cn(
                "border border-black px-3 py-2 text-right tabular-nums",
                netProfitDec.lt(0)
                  ? "text-destructive print:text-black"
                  : "text-emerald-700 print:text-black",
              )}
            >
              {formatBDTBn(pnl.netProfit)}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

interface ReportsViewProps {
  payload: ReportsPayload;
  shop: ShopInfo;
}

export function ReportsView({ payload, shop }: ReportsViewProps) {
  const router = useRouter();
  const [dateInput, setDateInput] = useState(payload.filters.date);
  const [monthInput, setMonthInput] = useState(payload.filters.month);
  const [yearInput, setYearInput] = useState(payload.filters.year);
  const [fromInput, setFromInput] = useState(payload.filters.from);
  const [toInput, setToInput] = useState(payload.filters.to);

  const goToTab = (tab: ReportTabKey) => {
    const qs = new URLSearchParams();
    qs.set("tab", tab);
    router.push(`/reports?${qs.toString()}`);
  };

  const applyPrimaryFilter = (params: Record<string, string>) => {
    const qs = new URLSearchParams({ tab: payload.tab, ...params });
    router.push(`/reports?${qs.toString()}`);
  };

  const handleCustomRange = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromInput || !toInput) return;
    const qs = new URLSearchParams({
      tab: payload.tab,
      from: fromInput,
      to: toInput,
    });
    router.push(`/reports?${qs.toString()}`);
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Screen Header & Controls */}
      <div className="space-y-4 print:hidden">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">রিপোর্ট</h1>
            <p className="text-sm text-muted-foreground">
              আয়-ব্যয়, দৈনিক ক্লোজিং, ক্যাশ ফ্লো, পণ্য, পার্টি ও স্টক বিশ্লেষণ
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={`/api/reports/export?${payload.exportQuery}`}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-input bg-background px-3 text-sm font-medium transition-colors hover:bg-muted"
            >
              <Download className="size-4" />
              Excel ডাউনলোড
            </a>
            <Button
              type="button"
              variant="outline"
              onClick={() => window.print()}
            >
              <Printer className="mr-1.5 size-4" />
              প্রিন্ট (A4)
            </Button>
          </div>
        </div>

        {/* Scrollable Tab Bar */}
        <div className="flex flex-wrap gap-1.5 rounded-lg border bg-card p-1.5">
          {REPORT_TABS.map((t) => (
            <Button
              key={t.key}
              type="button"
              size="sm"
              variant={payload.tab === t.key ? "default" : "ghost"}
              onClick={() => goToTab(t.key)}
            >
              {t.label}
            </Button>
          ))}
        </div>

        {/* Date / Month / Year + Custom Range Filter Bar */}
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              {payload.tab === "daily" && (
                <>
                  <span className="text-xs font-medium text-muted-foreground">
                    তারিখ:
                  </span>
                  <Input
                    type="date"
                    value={dateInput}
                    onChange={(e) => {
                      setDateInput(e.target.value);
                      if (e.target.value) {
                        applyPrimaryFilter({ date: e.target.value });
                      }
                    }}
                    className="w-40"
                  />
                </>
              )}

              {payload.tab === "monthly" && (
                <>
                  <span className="text-xs font-medium text-muted-foreground">
                    মাস:
                  </span>
                  <Input
                    type="month"
                    value={monthInput}
                    onChange={(e) => {
                      setMonthInput(e.target.value);
                      if (e.target.value) {
                        applyPrimaryFilter({ month: e.target.value });
                      }
                    }}
                    className="w-40"
                  />
                </>
              )}

              {payload.tab === "yearly" && (
                <>
                  <span className="text-xs font-medium text-muted-foreground">
                    বছর:
                  </span>
                  <Input
                    type="number"
                    min="2020"
                    max="2100"
                    value={yearInput}
                    onChange={(e) => setYearInput(e.target.value)}
                    className="w-28 tabular-nums"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      if (/^\d{4}$/.test(yearInput)) {
                        applyPrimaryFilter({ year: yearInput });
                      }
                    }}
                  >
                    দেখুন
                  </Button>
                </>
              )}
            </div>

            <form
              onSubmit={handleCustomRange}
              className="flex flex-wrap items-center gap-2"
            >
              <Calendar className="size-4 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">কাস্টম রেঞ্জ:</span>
              <Input
                type="date"
                value={fromInput}
                onChange={(e) => setFromInput(e.target.value)}
                className="w-36"
              />
              <span className="text-xs text-muted-foreground">থেকে</span>
              <Input
                type="date"
                value={toInput}
                onChange={(e) => setToInput(e.target.value)}
                className="w-36"
              />
              <Button type="submit" size="sm" variant="secondary">
                প্রয়োগ করুন
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Interactive Recharts (Screen only; tables print cleanly in A4 below) */}
        {payload.tab === "monthly" && payload.trend && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                দিনভিত্তিক বিক্রয় ও নিট লাভ চার্ট
              </CardTitle>
              <CardDescription>{payload.rangeLabelBn}</CardDescription>
            </CardHeader>
            <CardContent>
              <TrendLineChart data={payload.trend} mode="monthly" />
            </CardContent>
          </Card>
        )}

        {payload.tab === "yearly" && payload.trend && (
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">
                মাসভিত্তিক বিক্রয়, লাভ ও খরচ চার্ট
              </CardTitle>
              <CardDescription>{payload.rangeLabelBn}</CardDescription>
            </CardHeader>
            <CardContent>
              <YearlyBarChart data={payload.trend} />
            </CardContent>
          </Card>
        )}
      </div>

      {/* Printable A4 White-Paper Report Document */}
      <PrintDocument size="a4">
        <div className="space-y-5 text-sm text-black">
          {/* Shop & Report Header */}
          <div className="border-b-2 border-black pb-3 text-center">
            <h2 className="text-2xl font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-xs">{shop.address}</p>}
            {shop.phone && (
              <p className="text-xs">ফোন: {toBanglaDigits(shop.phone)}</p>
            )}
            <p className="mt-2 text-base font-bold underline underline-offset-4">
              {payload.titleBn}
            </p>
            <p className="mt-0.5 text-xs">সময়কাল: {payload.rangeLabelBn}</p>
          </div>

          {/* 1. DAILY */}
          {payload.tab === "daily" && payload.dayClosing && payload.pnl && (
            <div className="space-y-5">
              <div>
                <h3 className="mb-2 text-sm font-bold">
                  দৈনিক ক্লোজিং সারসংক্ষেপ (Day Closing)
                </h3>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="border border-black p-2">
                    <p className="text-[11px]">মোট মেমো</p>
                    <p className="tabular-nums text-base font-bold">
                      {toBanglaDigits(String(payload.dayClosing.salesCount))} টি
                    </p>
                  </div>
                  <div className="border border-black p-2">
                    <p className="text-[11px]">মোট বিক্রয়</p>
                    <p className="tabular-nums text-base font-bold">
                      {formatBDTBn(payload.dayClosing.salesTotal)}
                    </p>
                  </div>
                  <div className="border border-black p-2">
                    <p className="text-[11px]">নগদ / বাকি বিক্রয়</p>
                    <p className="tabular-nums text-xs font-semibold">
                      {formatBDTBn(payload.dayClosing.cashSales)} /{" "}
                      {formatBDTBn(payload.dayClosing.dueSales)}
                    </p>
                  </div>
                  <div className="border border-black p-2">
                    <p className="text-[11px]">ক্যাশ ড্রয়ারে প্রত্যাশিত নগদ</p>
                    <p className="tabular-nums text-base font-bold">
                      {formatBDTBn(payload.dayClosing.expectedCashInDrawer)}
                    </p>
                  </div>
                </div>

                <table className="mt-3 w-full border-collapse border border-black text-xs">
                  <tbody>
                    <tr>
                      <td className="border border-black px-2 py-1">বাকি আদায়</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                        {formatBDTBn(payload.dayClosing.dueCollected)}
                      </td>
                      <td className="border border-black px-2 py-1">নগদ রিফান্ড</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                        {formatBDTBn(payload.dayClosing.refunds)}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-black px-2 py-1">দৈনিক খরচ</td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                        {formatBDTBn(payload.dayClosing.expenses)}
                      </td>
                      <td className="border border-black px-2 py-1">
                        বেতন / অগ্রিম প্রদান
                      </td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                        {formatBDTBn(payload.dayClosing.salaryPaid)} /{" "}
                        {formatBDTBn(payload.dayClosing.advancePaid)}
                      </td>
                    </tr>
                    <tr>
                      <td className="border border-black px-2 py-1">
                        সাপ্লায়ার পরিশোধ ও ক্রয়
                      </td>
                      <td
                        colSpan={3}
                        className="border border-black px-2 py-1 text-right tabular-nums"
                      >
                        {formatBDTBn(payload.dayClosing.supplierPayments)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              <PnLStatementTable pnl={payload.pnl} />

              <div>
                <h3 className="mb-2 text-sm font-bold">
                  বিক্রয় মেমো তালিকা (
                  {toBanglaDigits(String(payload.dayClosing.memos.length))} টি)
                </h3>
                {payload.dayClosing.memos.length === 0 ? (
                  <p className="text-xs">এই দিনে কোনো বিক্রয় মেমো নেই।</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse border border-black text-xs">
                      <thead>
                        <tr className="border-b border-black">
                          <th className="border border-black px-2 py-1 text-left">
                            মেমো নং
                          </th>
                          <th className="border border-black px-2 py-1 text-left">
                            কাস্টমার
                          </th>
                          <th className="border border-black px-2 py-1 text-left">
                            ক্যাশিয়ার
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            মোট
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            আদায়
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            বাকি
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.dayClosing.memos.map((m) => (
                          <tr key={m.id}>
                            <td className="border border-black px-2 py-1 tabular-nums">
                              <Link
                                href={`/sales/${m.id}`}
                                className="hover:underline print:no-underline"
                              >
                                {m.invoiceNo}
                              </Link>
                            </td>
                            <td className="border border-black px-2 py-1">
                              {m.customerName}
                            </td>
                            <td className="border border-black px-2 py-1">
                              {m.cashierName}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(m.total)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(m.paid)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(m.due)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2 & 3. MONTHLY / YEARLY */}
          {(payload.tab === "monthly" || payload.tab === "yearly") &&
            payload.pnl &&
            payload.trend && (
              <div className="space-y-5">
                <PnLStatementTable pnl={payload.pnl} />

                {payload.pnl.expensesByCategory.length > 0 && (
                  <div>
                    <h3 className="mb-2 text-sm font-bold">
                      খাত অনুযায়ী পরিচালন খরচ
                    </h3>
                    <table className="w-full border-collapse border border-black text-xs">
                      <thead>
                        <tr className="border-b border-black">
                          <th className="border border-black px-2 py-1 text-left">
                            খাত
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            এন্ট্রি
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            টাকা
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            শতাংশ
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.pnl.expensesByCategory.map((e) => (
                          <tr key={e.categoryId}>
                            <td className="border border-black px-2 py-1">
                              {e.categoryName}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {toBanglaDigits(String(e.count))}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(e.amount)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {toBanglaDigits(e.sharePct)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div>
                  <h3 className="mb-2 text-sm font-bold">
                    {payload.tab === "yearly"
                      ? "মাসভিত্তিক সারসংক্ষেপ"
                      : "দিনভিত্তিক সারসংক্ষেপ"}
                  </h3>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse border border-black text-xs">
                      <thead>
                        <tr className="border-b border-black">
                          <th className="border border-black px-2 py-1 text-left">
                            {payload.tab === "yearly" ? "মাস" : "তারিখ"}
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            নিট বিক্রয়
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            মোট লাভ
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            খরচ ও বেতন
                          </th>
                          <th className="border border-black px-2 py-1 text-right">
                            নিট লাভ
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.trend.map((pt) => (
                          <tr key={pt.key}>
                            <td className="border border-black px-2 py-1">
                              {payload.tab === "yearly"
                                ? formatYearMonthBn(pt.key)
                                : formatDateBn(pt.key)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(pt.netSalesStr)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(pt.grossProfitStr)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums">
                              {formatBDTBn(pt.expensesStr)}
                            </td>
                            <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                              {formatBDTBn(pt.netProfitStr)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

          {/* 4. SALES BY PRODUCT */}
          {payload.tab === "products" && payload.products && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      পণ্য
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      বিক্রিত পরিমাণ
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      নিট বিক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      ক্রয় খরচ
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      লাভ
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মার্জিন
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.products.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="border border-black px-2 py-6 text-center"
                      >
                        কোনো বিক্রয় তথ্য নেই
                      </td>
                    </tr>
                  ) : (
                    payload.products.map((r) => (
                      <tr key={r.productId}>
                        <td className="border border-black px-2 py-1">
                          <div className="font-medium">
                            {r.productNameBn || r.productName}
                          </div>
                          <div className="tabular-nums text-[10px]">{r.sku}</div>
                        </td>
                        <td className="border border-black px-2 py-1 text-right whitespace-nowrap">
                          {r.qtyDisplay}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.netSales)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.cost)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                          {formatBDTBn(r.profit)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(r.marginPct)}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 5. SALES BY CUSTOMER */}
          {payload.tab === "customers" && payload.customers && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      কাস্টমার
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মেমো
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      নিট বিক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      আদায়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      বাকি
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      লাভ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.customers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="border border-black px-2 py-6 text-center"
                      >
                        কোনো বিক্রয় তথ্য নেই
                      </td>
                    </tr>
                  ) : (
                    payload.customers.map((r) => (
                      <tr key={r.customerId}>
                        <td className="border border-black px-2 py-1">
                          <div className="font-medium">{r.customerName}</div>
                          {r.phone && (
                            <div className="text-[10px]">
                              {toBanglaDigits(r.phone)}
                            </div>
                          )}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(String(r.invoiceCount))}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.netSales)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.paid)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.due)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                          {formatBDTBn(r.profit)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 6. SALES BY CASHIER */}
          {payload.tab === "cashiers" && payload.cashiers && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      ক্যাশিয়ার
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মেমো
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মোট বিক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      ফেরত
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      নিট বিক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      লাভ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.cashiers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="border border-black px-2 py-6 text-center"
                      >
                        কোনো বিক্রয় তথ্য নেই
                      </td>
                    </tr>
                  ) : (
                    payload.cashiers.map((r) => (
                      <tr key={r.cashierId}>
                        <td className="border border-black px-2 py-1 font-medium">
                          {r.cashierName}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(String(r.invoiceCount))}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.grossSales)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.returns)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                          {formatBDTBn(r.netSales)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.profit)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 7. PURCHASES BY SUPPLIER */}
          {payload.tab === "suppliers" && payload.suppliers && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      সাপ্লায়ার
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      ইনভয়েস
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মোট ক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      ফেরত
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      নিট ক্রয়
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      পরিশোধ
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      বাকি
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.suppliers.length === 0 ? (
                    <tr>
                      <td
                        colSpan={7}
                        className="border border-black px-2 py-6 text-center"
                      >
                        কোনো ক্রয় তথ্য নেই
                      </td>
                    </tr>
                  ) : (
                    payload.suppliers.map((r) => (
                      <tr key={r.supplierId}>
                        <td className="border border-black px-2 py-1 font-medium">
                          {r.supplierName}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(String(r.invoiceCount))}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.grossPurchases)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.returns)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                          {formatBDTBn(r.netPurchases)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.paid)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.due)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* 8. EXPENSES BY CATEGORY */}
          {payload.tab === "expenses" && payload.expenses && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      খরচের খাত
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      এন্ট্রি
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মোট টাকা
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      শতাংশ
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.expenses.rows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="border border-black px-2 py-6 text-center"
                      >
                        এই সময়ে কোনো পরিচালন খরচ নেই
                      </td>
                    </tr>
                  ) : (
                    payload.expenses.rows.map((r) => (
                      <tr key={r.categoryId}>
                        <td className="border border-black px-2 py-1 font-medium">
                          {r.categoryName}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(String(r.count))}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {formatBDTBn(r.amount)}
                        </td>
                        <td className="border border-black px-2 py-1 text-right tabular-nums">
                          {toBanglaDigits(r.sharePct)}%
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-black font-bold">
                    <td colSpan={2} className="border border-black px-2 py-1.5">
                      সর্বমোট খরচ
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatBDTBn(payload.expenses.total)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      ১০০%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* 9. STOCK VALUATION */}
          {payload.tab === "stock" && payload.stock && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse border border-black text-xs">
                <thead>
                  <tr className="border-b-2 border-black">
                    <th className="border border-black px-2 py-1.5 text-left">
                      পণ্য
                    </th>
                    <th className="border border-black px-2 py-1.5 text-left">
                      ক্যাটাগরি
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মজুদ
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      গড় ক্রয়মূল্য
                    </th>
                    <th className="border border-black px-2 py-1.5 text-right">
                      মোট মূল্য
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {payload.stock.rows.map((r) => (
                    <tr key={r.productId}>
                      <td className="border border-black px-2 py-1">
                        <div className="font-medium">
                          {r.productNameBn || r.productName}
                        </div>
                        <div className="tabular-nums text-[10px]">{r.sku}</div>
                      </td>
                      <td className="border border-black px-2 py-1">
                        {r.categoryName}
                      </td>
                      <td className="border border-black px-2 py-1 text-right whitespace-nowrap">
                        {r.stockDisplay}
                      </td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums">
                        {formatBDTBn(r.avgCost)}
                      </td>
                      <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                        {formatBDTBn(r.stockValue)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-black text-sm font-bold">
                    <td colSpan={4} className="border border-black px-2 py-1.5">
                      সর্বমোট স্টক মূল্য (
                      {toBanglaDigits(String(payload.stock.productCount))} টি
                      পণ্য)
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatBDTBn(payload.stock.totalValue)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* 10. DUES */}
          {payload.tab === "dues" && payload.dues && (
            <div className="space-y-5">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="border border-black p-2">
                  <p className="text-[11px]">মোট পাওনা (কাস্টমার)</p>
                  <p className="tabular-nums text-base font-bold">
                    {formatBDTBn(payload.dues.totalReceivable)}
                  </p>
                </div>
                <div className="border border-black p-2">
                  <p className="text-[11px]">মোট দেনা (সাপ্লায়ার)</p>
                  <p className="tabular-nums text-base font-bold">
                    {formatBDTBn(payload.dues.totalPayable)}
                  </p>
                </div>
                <div className="border border-black p-2">
                  <p className="text-[11px]">নিট অবস্থান</p>
                  <p className="tabular-nums text-base font-bold">
                    {formatBDTBn(payload.dues.netPosition)}
                  </p>
                </div>
              </div>

              <div>
                <h3 className="mb-1.5 text-sm font-bold">
                  কাস্টমারের কাছে পাওনা (
                  {toBanglaDigits(String(payload.dues.customers.length))} জন)
                </h3>
                <table className="w-full border-collapse border border-black text-xs">
                  <thead>
                    <tr className="border-b border-black">
                      <th className="border border-black px-2 py-1 text-left">
                        নাম
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        ফোন
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        পুরাতন তারিখ
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        বয়স
                      </th>
                      <th className="border border-black px-2 py-1 text-right">
                        বাকি
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.dues.customers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="border border-black px-2 py-4 text-center"
                        >
                          কোনো পাওনা নেই
                        </td>
                      </tr>
                    ) : (
                      payload.dues.customers.map((c) => (
                        <tr key={c.id}>
                          <td className="border border-black px-2 py-1 font-medium">
                            {c.name}
                          </td>
                          <td className="border border-black px-2 py-1 tabular-nums">
                            {c.phone ? toBanglaDigits(c.phone) : "—"}
                          </td>
                          <td className="border border-black px-2 py-1">
                            {formatDateBn(c.oldestDueDate)}
                          </td>
                          <td className="border border-black px-2 py-1">
                            {c.ageBucketLabelBn}
                          </td>
                          <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                            {formatBDTBn(c.balance)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              <div>
                <h3 className="mb-1.5 text-sm font-bold">
                  সাপ্লায়ারকে দেনা (
                  {toBanglaDigits(String(payload.dues.suppliers.length))} জন)
                </h3>
                <table className="w-full border-collapse border border-black text-xs">
                  <thead>
                    <tr className="border-b border-black">
                      <th className="border border-black px-2 py-1 text-left">
                        নাম
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        ফোন
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        পুরাতন তারিখ
                      </th>
                      <th className="border border-black px-2 py-1 text-left">
                        বয়স
                      </th>
                      <th className="border border-black px-2 py-1 text-right">
                        দেনা
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.dues.suppliers.length === 0 ? (
                      <tr>
                        <td
                          colSpan={5}
                          className="border border-black px-2 py-4 text-center"
                        >
                          কোনো দেনা নেই
                        </td>
                      </tr>
                    ) : (
                      payload.dues.suppliers.map((s) => (
                        <tr key={s.id}>
                          <td className="border border-black px-2 py-1 font-medium">
                            {s.name}
                          </td>
                          <td className="border border-black px-2 py-1 tabular-nums">
                            {s.phone ? toBanglaDigits(s.phone) : "—"}
                          </td>
                          <td className="border border-black px-2 py-1">
                            {formatDateBn(s.oldestDueDate)}
                          </td>
                          <td className="border border-black px-2 py-1">
                            {s.ageBucketLabelBn}
                          </td>
                          <td className="border border-black px-2 py-1 text-right tabular-nums font-semibold">
                            {formatBDTBn(s.balance)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* 11. CASH FLOW */}
          {payload.tab === "cashflow" && payload.cashFlow && (
            <div className="space-y-4">
              <div className="overflow-x-auto">
                <table className="w-full border-collapse border border-black text-xs">
                  <thead>
                    <tr className="border-b-2 border-black">
                      <th className="border border-black px-2 py-1.5 text-left">
                        অ্যাকাউন্ট
                      </th>
                      <th className="border border-black px-2 py-1.5 text-right">
                        শুরুর ব্যালেন্স
                      </th>
                      <th className="border border-black px-2 py-1.5 text-right">
                        মোট জমা (IN)
                      </th>
                      <th className="border border-black px-2 py-1.5 text-right">
                        মোট প্রদান (OUT)
                      </th>
                      <th className="border border-black px-2 py-1.5 text-right">
                        সমাপনী ব্যালেন্স
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.cashFlow.accounts.map((a) => (
                      <tr key={a.accountId}>
                        <td className="border border-black px-2 py-1.5 align-top">
                          <div className="font-semibold">{a.accountName}</div>
                          {a.inByCategory.length > 0 && (
                            <div className="mt-1 text-[10px]">
                              <span className="font-semibold">জমা: </span>
                              {a.inByCategory
                                .map(
                                  (c) =>
                                    `${c.labelBn} (${formatBDTBn(c.amount)})`,
                                )
                                .join(", ")}
                            </div>
                          )}
                          {a.outByCategory.length > 0 && (
                            <div className="mt-0.5 text-[10px]">
                              <span className="font-semibold">প্রদান: </span>
                              {a.outByCategory
                                .map(
                                  (c) =>
                                    `${c.labelBn} (${formatBDTBn(c.amount)})`,
                                )
                                .join(", ")}
                            </div>
                          )}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right align-top tabular-nums">
                          {formatBDTBn(a.openingBalance)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right align-top tabular-nums">
                          {formatBDTBn(a.totalIn)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right align-top tabular-nums">
                          {formatBDTBn(a.totalOut)}
                        </td>
                        <td className="border border-black px-2 py-1.5 text-right align-top tabular-nums font-bold">
                          {formatBDTBn(a.closingBalance)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-black font-bold">
                      <td className="border border-black px-2 py-1.5">সর্বমোট</td>
                      <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                        {formatBDTBn(payload.cashFlow.totalOpening)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                        {formatBDTBn(payload.cashFlow.totalIn)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                        {formatBDTBn(payload.cashFlow.totalOut)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                        {formatBDTBn(payload.cashFlow.totalClosing)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
          )}

          {shop.memoFooter && (
            <p className="mt-6 border-t border-black pt-2 text-center text-xs">
              {shop.memoFooter}
            </p>
          )}
        </div>
      </PrintDocument>
    </div>
  );
}
