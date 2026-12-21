"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  CalendarClock,
  Receipt,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";
import { ExpenseFormDialog } from "@/components/forms/expense-form-dialog";
import { Badge } from "@/components/ui/badge";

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
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import type { RecurringExpenseItem } from "@/lib/services/expenses";
import type { OwnerDashboardData } from "@/lib/services/report";

interface OwnerDashboardProps {
  userName: string;
  data: OwnerDashboardData;
}

export function OwnerDashboard({ userName, data }: OwnerDashboardProps) {
  const [payingRecurring, setPayingRecurring] =
    useState<RecurringExpenseItem | null>(null);

  const monthNetDec = toDec(data.monthNetProfit);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            স্বাগতম, {userName}
          </h1>
          <p className="text-sm text-muted-foreground">
            দোকানের আজকের ও এই মাসের সারসংক্ষেপ
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <LinkButton href="/pos">
            <ShoppingCart className="mr-1.5 size-4" />
            বিক্রয় POS
          </LinkButton>
          <LinkButton variant="outline" href="/reports">
            <TrendingUp className="mr-1.5 size-4" />
            পূর্ণ রিপোর্ট
          </LinkButton>
        </div>
      </div>

      {/* 7 KPI Cards — 2 per row on mobile, 4 on desktop */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              আজকের বিক্রয় (নিট)
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold leading-tight sm:text-[28px]">
              {formatBDTBn(data.todayNetSales)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              আজকের লাভ (মোট)
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold leading-tight text-emerald-700 sm:text-[28px] dark:text-emerald-400">
              {formatBDTBn(data.todayGrossProfit)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              এই মাসের নিট লাভ
            </CardDescription>
            <CardTitle
              className={
                monthNetDec.lt(0)
                  ? "whitespace-nowrap tabular-nums text-lg font-bold leading-tight text-destructive sm:text-[28px]"
                  : "whitespace-nowrap tabular-nums text-lg font-bold leading-tight text-emerald-700 sm:text-[28px] dark:text-emerald-400"
              }
            >
              {formatBDTBn(data.monthNetProfit)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Link href="/accounts" className="block">
          <Card className="h-full transition-colors hover:bg-muted/40">
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="flex items-center justify-between gap-1 text-xs sm:text-sm">
                <span className="truncate">ক্যাশে আছে</span>
                <Banknote className="size-4 shrink-0 text-emerald-600" />
              </CardDescription>
              <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold leading-tight sm:text-[28px]">
                {formatBDTBn(data.cashBalance)}
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/dues" className="block">
          <Card className="h-full transition-colors hover:bg-muted/40">
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="flex items-center justify-between gap-1 text-xs sm:text-sm">
                <span className="truncate">মোট পাওনা</span>
                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold leading-tight text-emerald-700 sm:text-[28px] dark:text-emerald-400">
                {formatBDTBn(data.totalReceivable)}
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/dues" className="block">
          <Card className="h-full transition-colors hover:bg-muted/40">
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="flex items-center justify-between gap-1 text-xs sm:text-sm">
                <span className="truncate">মোট দেনা</span>
                <ArrowUpRight className="size-4 shrink-0 text-muted-foreground" />
              </CardDescription>
              <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold leading-tight text-destructive sm:text-[28px]">
                {formatBDTBn(data.totalPayable)}
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>

        <Link href="/stock?low=1" className="col-span-2 block">
          <Card
            className={
              data.lowStockCount > 0
                ? "h-full border-destructive/50 transition-colors hover:bg-destructive/5"
                : "h-full transition-colors hover:bg-muted/40"
            }
          >
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="flex items-center justify-between text-xs sm:text-sm">
                <span>কম স্টক পণ্য (তালিকা দেখুন)</span>
                <AlertTriangle
                  className={
                    data.lowStockCount > 0
                      ? "size-4 shrink-0 text-destructive"
                      : "size-4 shrink-0 text-muted-foreground"
                  }
                />
              </CardDescription>
              <CardTitle
                className={
                  data.lowStockCount > 0
                    ? "whitespace-nowrap tabular-nums text-xl font-bold leading-tight text-destructive sm:text-[28px]"
                    : "whitespace-nowrap tabular-nums text-xl font-bold leading-tight sm:text-[28px]"
                }
              >
                {toBanglaDigits(String(data.lowStockCount))} টি পণ্য
              </CardTitle>
            </CardHeader>
          </Card>
        </Link>
      </div>

      {/* Pending Recurring Expenses This Month */}
      {data.pendingRecurring.length > 0 && (
        <Card className="border-amber-400/60 bg-amber-50/40 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-amber-800 dark:text-amber-300">
              <CalendarClock className="size-4" />
              এই মাসে বাকি থাকা নিয়মিত খরচ (
              {toBanglaDigits(String(data.pendingRecurring.length))} টি)
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.pendingRecurring.map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{rec.name}</p>
                  <p className="text-xs text-muted-foreground">
                    প্রতি মাসের {toBanglaDigits(String(rec.dayOfMonth))} তারিখ •{" "}
                    <span className="tabular-nums font-semibold text-destructive">
                      {formatBDTBn(rec.amount)}
                    </span>
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPayingRecurring(rec)}
                >
                  পরিশোধ
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* 30-day Line Chart */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            গত ৩০ দিনের বিক্রয় ও মোট লাভের ধারা
          </CardTitle>
          <CardDescription>
            নিট বিক্রয় বনাম মোট লাভ (Gross Profit)
          </CardDescription>
        </CardHeader>
        <CardContent>
          <TrendLineChart data={data.trend30Days} mode="dashboard30" />
        </CardContent>
      </Card>

      {/* Bottom Grid: Top 5 Products + Recent 10 Sales */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-base">
                এই মাসের সেরা ৫ লাভজনক পণ্য
              </CardTitle>
              <CardDescription>লাভের ভিত্তিতে শীর্ষ ৫ প্রোডাক্ট</CardDescription>
            </div>
            <LinkButton
              variant="ghost"
              size="sm"
              href="/reports?tab=products"
            >
              সব দেখুন
            </LinkButton>
          </CardHeader>
          <CardContent>
            {data.topProductsMonth.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                এই মাসে এখনো কোনো বিক্রয় হয়নি
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>পণ্য</TableHead>
                      <TableHead className="text-right">পরিমাণ</TableHead>
                      <TableHead className="text-right">বিক্রয়</TableHead>
                      <TableHead className="text-right">লাভ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.topProductsMonth.map((p) => (
                      <TableRow key={p.productId}>
                        <TableCell>
                          <Link
                            href={`/products/${p.productId}`}
                            className="font-medium hover:underline"
                          >
                            {p.productNameBn || p.productName}
                          </Link>
                        </TableCell>
                        <TableCell className="text-right text-xs whitespace-nowrap">
                          {p.qtyDisplay}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs whitespace-nowrap">
                          {formatBDTBn(p.netSales)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                          {formatBDTBn(p.profit)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Receipt className="size-4" />
                সাম্প্রতিক ১০টি বিক্রয়
              </CardTitle>
              <CardDescription>সর্বশেষ সম্পন্ন মেমোসমূহ</CardDescription>
            </div>
            <LinkButton variant="ghost" size="sm" href="/sales">
              সব দেখুন
            </LinkButton>
          </CardHeader>
          <CardContent>
            {data.recentSales.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                এখনো কোনো বিক্রয় হয়নি
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>মেমো</TableHead>
                      <TableHead>কাস্টমার</TableHead>
                      <TableHead className="text-right">মোট</TableHead>
                      <TableHead className="text-right">বাকি</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.recentSales.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="whitespace-nowrap">
                          <Link
                            href={`/sales/${s.id}`}
                            className="tabular-nums text-xs font-medium hover:underline"
                          >
                            {s.invoiceNo}
                          </Link>
                          <p className="text-[10px] text-muted-foreground">
                            {formatDateBn(s.date, { withTime: true })}
                          </p>
                        </TableCell>
                        <TableCell className="max-w-[130px] truncate text-xs">
                          {s.customerName}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs font-semibold whitespace-nowrap">
                          {formatBDTBn(s.total)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs whitespace-nowrap">
                          {toDec(s.due).gt(0) ? (
                            <Badge variant="destructive" className="tabular-nums">
                              {formatBDTBn(s.due)}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Pay Pending Recurring Expense Dialog */}
      <ExpenseFormDialog
        open={Boolean(payingRecurring)}
        onOpenChange={(open) => {
          if (!open) setPayingRecurring(null);
        }}
        prefillRecurring={
          payingRecurring
            ? { item: payingRecurring, yearMonth: data.currentMonth }
            : null
        }
      />
    </div>
  );
}
