import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink, History, SlidersHorizontal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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
import { requirePageRole } from "@/lib/auth-helpers";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits } from "@/lib/money";
import { getProductStockHistory } from "@/lib/services/stock";

interface StockHistoryPageProps {
  params: Promise<{ id: string }>;
}

async function StockHistoryContent({ params }: StockHistoryPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const { id } = await params;

  const history = await getProductStockHistory(id, user.role);
  if (!history) {
    notFound();
  }

  const canSeeCost = user.role !== "CASHIER";
  const canAdjust = user.role === "OWNER" || user.role === "MANAGER";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/stock"
            aria-label="স্টক তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {history.nameBn || history.name} — স্টক হিস্টরি
            </h1>
            <p className="text-sm text-muted-foreground">
              SKU: <span className="tabular-nums">{history.sku}</span>
              {history.nameBn ? ` • ${history.name}` : ""}
            </p>
          </div>
        </div>

        {canAdjust && (
          <LinkButton href={`/stock/adjust?product=${history.productId}`}>
            <SlidersHorizontal className="mr-1.5 size-4" />
            স্টক সমন্বয় / নষ্ট
          </LinkButton>
        )}
      </div>

      {/* Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>বর্তমান স্টক</CardDescription>
            <CardTitle className="text-xl">{history.stockDisplay}</CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            বেস পরিমাণ: {toBanglaDigits(history.stockQty)}{" "}
            {history.baseUnitNameBn}
          </CardContent>
        </Card>

        {canSeeCost && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>গড় ক্রয়মূল্য</CardDescription>
              <CardTitle className="tabular-nums text-xl">
                {history.avgCost ? formatBDT(history.avgCost) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              প্রতি {history.baseUnitNameBn}
            </CardContent>
          </Card>
        )}

        {canSeeCost && (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>মোট স্টক মূল্য</CardDescription>
              <CardTitle className="tabular-nums text-xl">
                {history.stockValue ? formatBDT(history.stockValue) : "—"}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              স্টক × গড় ক্রয়মূল্য
            </CardContent>
          </Card>
        )}
      </div>

      {/* Movement Ledger */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <History className="size-4" />
            স্টক মুভমেন্ট লেজার
          </CardTitle>
          <CardDescription>
            সর্বশেষ {toBanglaDigits(String(history.movements.length))} টি
            লেনদেন
          </CardDescription>
        </CardHeader>
        <CardContent>
          {history.movements.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">
              এখনো কোনো স্টক মুভমেন্ট রেকর্ড হয়নি
            </p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>তারিখ ও সময়</TableHead>
                    <TableHead>ধরন</TableHead>
                    <TableHead className="text-right">পরিমাণ</TableHead>
                    <TableHead className="text-right">ব্যালেন্স</TableHead>
                    {canSeeCost && (
                      <TableHead className="text-right">কস্ট / ক্ষতি</TableHead>
                    )}
                    <TableHead>রেফারেন্স</TableHead>
                    <TableHead>নোট</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {history.movements.map((m) => (
                    <TableRow key={m.id}>
                      <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                        {formatDateBn(m.date, { withTime: true })}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            m.type === "DAMAGE"
                              ? "destructive"
                              : m.type === "SALE_RETURN" ||
                                  m.type === "PURCHASE_RETURN"
                                ? "outline"
                                : "secondary"
                          }
                        >
                          {m.typeLabelBn}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div
                          className={
                            m.isPositive
                              ? "tabular-nums text-sm font-semibold text-emerald-700 dark:text-emerald-400"
                              : "tabular-nums text-sm font-semibold text-destructive"
                          }
                        >
                          {m.isPositive ? "+" : ""}
                          {toBanglaDigits(m.qtyBase)} {history.baseUnitNameBn}
                        </div>
                        <div className="text-[11px] text-muted-foreground">
                          {m.qtyDisplay}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <div className="font-medium text-sm">
                          {m.balanceDisplay}
                        </div>
                        <div className="tabular-nums text-[11px] text-muted-foreground">
                          {toBanglaDigits(m.balanceAfter)}{" "}
                          {history.baseUnitNameBn}
                        </div>
                      </TableCell>
                      {canSeeCost && (
                        <TableCell className="text-right tabular-nums text-xs whitespace-nowrap">
                          <div>
                            {m.costPerBase ? formatBDT(m.costPerBase) : "—"}
                          </div>
                          {m.lossValue && (
                            <div className="font-semibold text-destructive">
                              ক্ষতি: {formatBDT(m.lossValue)}
                            </div>
                          )}
                        </TableCell>
                      )}
                      <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                        {m.refHref && m.refLabel ? (
                          <Link
                            href={m.refHref}
                            className="inline-flex items-center gap-1 tabular-nums text-primary hover:underline"
                          >
                            {m.refLabel}
                            <ExternalLink className="size-3" />
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      <TableCell className="max-w-xs text-xs text-muted-foreground">
                        <div>{m.note ?? "—"}</div>
                        <div className="text-[10px] opacity-80">
                          {m.createdByName}
                        </div>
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

export default function StockHistoryPage(props: StockHistoryPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <StockHistoryContent params={props.params} />
    </Suspense>
  );
}
