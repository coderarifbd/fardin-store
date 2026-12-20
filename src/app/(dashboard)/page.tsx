import { Suspense } from "react";
import Link from "next/link";
import { Receipt, ShoppingCart } from "lucide-react";
import { OwnerDashboard } from "@/components/dashboard/owner-dashboard";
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
import { requireUser } from "@/lib/auth-helpers";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import { measurePageLoad } from "@/lib/perf";
import {
  getCashierDashboardData,
  getOwnerDashboardData,
} from "@/lib/services/report";

async function DashboardContent() {
  const user = await requireUser();

  // CASHIER sees ONLY today's own sales summary (no cost/profit) + quick POS button
  if (user.role === "CASHIER") {
    const data = await measurePageLoad("/ (cashier)", () =>
      getCashierDashboardData(user.id),
    );
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              স্বাগতম, {user.name}
            </h1>
            <p className="text-sm text-muted-foreground">
              আজকের আপনার বিক্রয়ের সারসংক্ষেপ
            </p>
          </div>
          <LinkButton size="lg" href="/pos">
            <ShoppingCart className="mr-2 size-5" />
            বিক্রয় POS খুলুন
          </LinkButton>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>আজকের বিক্রয় সংখ্যা</CardDescription>
              <CardTitle className="tabular-nums text-[28px] font-bold leading-tight">
                {toBanglaDigits(String(data.todaySalesCount))} টি মেমো
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>আজকের মোট বিক্রয়</CardDescription>
              <CardTitle className="tabular-nums text-[28px] font-bold leading-tight">
                {formatBDTBn(data.todaySalesTotal)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>আদায় / বাকি</CardDescription>
              <CardTitle className="tabular-nums text-xl font-bold leading-tight">
                {formatBDTBn(data.todayPaidTotal)} /{" "}
                <span className="text-destructive">
                  {formatBDTBn(data.todayDueTotal)}
                </span>
              </CardTitle>
            </CardHeader>
          </Card>
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="flex items-center gap-2 text-base">
              <Receipt className="size-4" />
              আজকের আপনার মেমোসমূহ
            </CardTitle>
            <LinkButton variant="ghost" size="sm" href="/sales">
              সব দেখুন
            </LinkButton>
          </CardHeader>
          <CardContent>
            {data.recentOwnSales.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                আজ এখনো কোনো বিক্রয় হয়নি। POS থেকে নতুন বিক্রয় শুরু করুন।
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>মেমো নং</TableHead>
                      <TableHead>সময়</TableHead>
                      <TableHead>কাস্টমার</TableHead>
                      <TableHead className="text-right">মোট</TableHead>
                      <TableHead className="text-right">বাকি</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.recentOwnSales.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell className="tabular-nums text-xs font-medium">
                          <Link
                            href={`/sales/${s.id}`}
                            className="hover:underline"
                          >
                            {s.invoiceNo}
                          </Link>
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          {formatDateBn(s.date, { withTime: true })}
                        </TableCell>
                        <TableCell className="text-sm">
                          {s.customerName}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-semibold">
                          {formatBDTBn(s.total)}
                        </TableCell>
                        <TableCell
                          className={
                            toDec(s.due).gt(0)
                              ? "text-right tabular-nums text-sm font-semibold text-destructive"
                              : "text-right tabular-nums text-sm text-muted-foreground"
                          }
                        >
                          {toDec(s.due).gt(0) ? formatBDTBn(s.due) : "—"}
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
    );
  }

  const data = await measurePageLoad("/ (owner)", () =>
    getOwnerDashboardData(),
  );
  return <OwnerDashboard userName={user.name} data={data} />;
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="h-24 animate-pulse rounded-xl border bg-card" />
            <div className="h-24 animate-pulse rounded-xl border bg-card" />
            <div className="h-24 animate-pulse rounded-xl border bg-card" />
            <div className="h-24 animate-pulse rounded-xl border bg-card" />
          </div>
          <div className="h-72 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}
