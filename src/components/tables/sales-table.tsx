"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  tableFeatures,
  useTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  Ban,
  Calendar,
  Eye,
  Loader2,
  Pencil,
  Printer,
  Search,
  ShoppingCart,
} from "lucide-react";
import { toast } from "sonner";
import { cancelSaleAction } from "@/actions/sale";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { DocStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
import type { SaleListItem } from "@/lib/services/sale";

const features = tableFeatures({});

const STATUS_LABELS_BN: Record<DocStatus, string> = {
  DRAFT: "খসড়া",
  POSTED: "সম্পন্ন",
  CANCELLED: "বাতিল",
};

const STATUS_FILTER_LABELS: Record<"ALL" | DocStatus, string> = {
  ALL: "সব স্ট্যাটাস",
  POSTED: "সম্পন্ন",
  DRAFT: "খসড়া",
  CANCELLED: "বাতিল",
};

interface SalesTableProps {
  items: SaleListItem[];
  totalCount: number;
  page: number;
  totalPages: number;
  sumTotal: string;
  sumPaid: string;
  sumDue: string;
  sumProfit: string | null;
  canManage: boolean;
  customers: Array<{ id: string; name: string }>;
  cashiers: Array<{ id: string; name: string }>;
  initialFilters: {
    from: string;
    to: string;
    customerId: string;
    cashierId: string;
    status: "ALL" | DocStatus;
    search: string;
  };
}

export function SalesTable({
  items,
  totalCount,
  page,
  totalPages,
  sumTotal,
  sumPaid,
  sumDue,
  sumProfit,
  canManage,
  customers,
  cashiers,
  initialFilters,
}: SalesTableProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [fromInput, setFromInput] = useState(initialFilters.from);
  const [toInput, setToInput] = useState(initialFilters.to);

  const [cancelTarget, setCancelTarget] = useState<SaleListItem | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  const buildUrl = (
    overrides: Partial<{
      from: string;
      to: string;
      customerId: string;
      cashierId: string;
      status: "ALL" | DocStatus;
      search: string;
      page: number;
    }>,
  ) => {
    const next = {
      from: overrides.from ?? initialFilters.from,
      to: overrides.to ?? initialFilters.to,
      customerId: overrides.customerId ?? initialFilters.customerId,
      cashierId: overrides.cashierId ?? initialFilters.cashierId,
      status: overrides.status ?? initialFilters.status,
      search: overrides.search ?? initialFilters.search,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.from) qs.set("from", next.from);
    if (next.to) qs.set("to", next.to);
    if (next.customerId) qs.set("customer", next.customerId);
    if (canManage && next.cashierId) qs.set("cashier", next.cashierId);
    if (next.status !== "ALL") qs.set("status", next.status);
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `/sales?${query}` : "/sales";
  };

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(
      buildUrl({
        search: searchInput,
        from: fromInput,
        to: toInput,
        page: 1,
      }),
    );
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const result = await cancelSaleAction({
        id: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("বিক্রয় বাতিল করা হয়েছে এবং স্টক ও হিসাব সমন্বয় হয়েছে");
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    });
  };

  const columns = useMemo<ColumnDef<typeof features, SaleListItem>[]>(() => {
    const cols: ColumnDef<typeof features, SaleListItem>[] = [
      {
        id: "invoiceNo",
        header: "ইনভয়েস নং",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              href={`/sales/${row.original.id}`}
              className="tabular-nums text-xs font-medium hover:underline sm:text-sm"
            >
              {row.original.invoiceNo}
            </Link>
            {row.original.isRevised && (
              <Badge variant="outline" className="h-4 px-1 text-[10px]">
                সংশোধিত
              </Badge>
            )}
          </div>
        ),
      },
      {
        id: "date",
        header: "সময়",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs sm:text-sm">
            {formatDateBn(row.original.date, { withTime: true })}
          </span>
        ),
      },
      {
        id: "customer",
        header: "কাস্টমার",
        cell: ({ row }) => (
          <Link
            href={`/customers/${row.original.customerId}`}
            className="text-sm hover:underline"
          >
            {row.original.customerName}
          </Link>
        ),
      },
      {
        id: "total",
        header: () => <span className="block text-right">মোট</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums text-xs sm:text-sm">
            {formatBDT(row.original.total)}
          </span>
        ),
      },
      {
        id: "paid",
        header: () => <span className="block text-right">আদায়</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums text-xs sm:text-sm">
            {formatBDT(row.original.paid)}
          </span>
        ),
      },
      {
        id: "due",
        header: () => <span className="block text-right">বাকি</span>,
        cell: ({ row }) => {
          const d = toDec(row.original.due);
          return (
            <span
              className={
                d.gt(0) && row.original.status !== "CANCELLED"
                  ? "block text-right tabular-nums text-xs font-semibold text-destructive sm:text-sm"
                  : "block text-right tabular-nums text-xs sm:text-sm"
              }
            >
              {formatBDT(d)}
            </span>
          );
        },
      },
    ];

    if (canManage) {
      cols.push({
        id: "profit",
        header: () => <span className="block text-right">লাভ</span>,
        cell: ({ row }) => {
          const p = row.original.grossProfit
            ? toDec(row.original.grossProfit)
            : null;
          return (
            <span
              className={
                p && p.lt(0)
                  ? "block text-right tabular-nums text-xs text-destructive sm:text-sm"
                  : "block text-right tabular-nums text-xs text-emerald-700 dark:text-emerald-400 sm:text-sm"
              }
            >
              {p ? formatBDT(p) : "—"}
            </span>
          );
        },
      });
    }

    cols.push(
      {
        id: "cashier",
        header: "ক্যাশিয়ার",
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground sm:text-sm">
            {row.original.cashierName}
          </span>
        ),
      },
      {
        id: "status",
        header: "স্ট্যাটাস",
        cell: ({ row }) => {
          const s = row.original.status;
          const rStatus = row.original.returnStatus;
          return (
            <div className="flex flex-wrap items-center gap-1">
              <Badge
                variant={
                  s === "POSTED"
                    ? "secondary"
                    : s === "CANCELLED"
                      ? "destructive"
                      : "outline"
                }
              >
                {STATUS_LABELS_BN[s]}
              </Badge>
              {rStatus === "PARTIAL" && (
                <Badge
                  variant="outline"
                  className="border-amber-500 text-amber-700 dark:text-amber-400"
                >
                  আংশিক ফেরত
                </Badge>
              )}
              {rStatus === "FULL" && (
                <Badge variant="destructive">সম্পূর্ণ ফেরত</Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="block text-right">অ্যাকশন</span>,
        cell: ({ row }) => {
          const s = row.original;
          return (
            <div className="flex justify-end gap-1">
              <LinkButton
                variant="outline"
                size="sm"
                href={`/sales/${s.id}`}
                title="বিস্তারিত দেখুন"
              >
                <Eye className="size-3.5" />
              </LinkButton>
              {s.canEdit && (
                <LinkButton
                  variant="outline"
                  size="sm"
                  href={`/sales/${s.id}/edit`}
                  title="এডিট"
                >
                  <Pencil className="size-3.5" />
                </LinkButton>
              )}
              <LinkButton
                variant="outline"
                size="sm"
                href={`/sales/${s.id}?print=thermal`}
                title="মেমো পুনরায় প্রিন্ট"
              >
                <Printer className="size-3.5" />
              </LinkButton>
              {canManage && s.status === "POSTED" && s.returnStatus === "NONE" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCancelTarget(s);
                    setCancelReason("");
                  }}
                  title="বিক্রয় বাতিল"
                >
                  <Ban className="size-3.5 text-destructive" />
                </Button>
              )}
            </div>
          );
        },
      },
    );

    return cols;
  }, [canManage]);

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const selectedCustomerLabel = initialFilters.customerId
    ? (customers.find((c) => c.id === initialFilters.customerId)?.name ??
      "সব কাস্টমার")
    : "সব কাস্টমার";

  const selectedCashierLabel = initialFilters.cashierId
    ? (cashiers.find((u) => u.id === initialFilters.cashierId)?.name ??
      "সব ক্যাশিয়ার")
    : "সব ক্যাশিয়ার";

  const sumDueDec = toDec(sumDue);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">বিক্রয় তালিকা</h1>
          <p className="text-sm text-muted-foreground">
            বিক্রয় ইনভয়েস, আদায় ও মেমো প্রিন্ট (Sales)
          </p>
        </div>

        <LinkButton href="/pos" className="w-full sm:w-auto">
          <ShoppingCart className="mr-1.5 size-4" />
          নতুন বিক্রয় (POS)
        </LinkButton>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            বিক্রয় ({toBanglaDigits(String(totalCount))})
          </CardTitle>

          <form onSubmit={handleFilterSubmit} className="mt-3 space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="ইনভয়েস নং দিয়ে খুঁজুন..."
                  className="pl-8"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Calendar className="size-4 text-muted-foreground" />
                <Input
                  type="date"
                  value={fromInput}
                  onChange={(e) => setFromInput(e.target.value)}
                  className="w-36"
                  aria-label="শুরুর তারিখ"
                />
                <span className="text-xs text-muted-foreground">থেকে</span>
                <Input
                  type="date"
                  value={toInput}
                  onChange={(e) => setToInput(e.target.value)}
                  className="w-36"
                  aria-label="শেষ তারিখ"
                />
                <Button type="submit" size="sm" variant="secondary">
                  ফিল্টার
                </Button>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Select
                value={initialFilters.customerId || "__ALL__"}
                onValueChange={(val) => {
                  router.push(
                    buildUrl({
                      customerId: val === "__ALL__" ? "" : (val ?? ""),
                      page: 1,
                    }),
                  );
                }}
              >
                <SelectTrigger className="w-full sm:w-48">
                  <span className="truncate">{selectedCustomerLabel}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব কাস্টমার</SelectItem>
                  {customers.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {canManage && (
                <Select
                  value={initialFilters.cashierId || "__ALL__"}
                  onValueChange={(val) => {
                    router.push(
                      buildUrl({
                        cashierId: val === "__ALL__" ? "" : (val ?? ""),
                        page: 1,
                      }),
                    );
                  }}
                >
                  <SelectTrigger className="w-full sm:w-44">
                    <span className="truncate">{selectedCashierLabel}</span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__ALL__">সব ক্যাশিয়ার</SelectItem>
                    {cashiers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}

              <Select
                value={initialFilters.status}
                onValueChange={(val) => {
                  if (val) {
                    router.push(
                      buildUrl({ status: val as "ALL" | DocStatus, page: 1 }),
                    );
                  }
                }}
              >
                <SelectTrigger className="w-full sm:w-36">
                  <span>{STATUS_FILTER_LABELS[initialFilters.status]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">সব স্ট্যাটাস</SelectItem>
                  <SelectItem value="POSTED">সম্পন্ন</SelectItem>
                  <SelectItem value="CANCELLED">বাতিল</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </form>
        </CardHeader>

        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
              <p className="text-sm font-medium">কোনো বিক্রয় পাওয়া যায়নি</p>
              <p className="mt-1 text-xs text-muted-foreground">
                তারিখ বা ফিল্টার পরিবর্তন করুন অথবা POS থেকে নতুন বিক্রয় করুন।
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((hg) => (
                    <TableRow key={hg.id}>
                      {hg.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder ? null : (
                            <table.FlexRender header={header} />
                          )}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getAllCells().map((cell) => (
                        <TableCell key={cell.id}>
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3} className="font-semibold">
                      মোট
                      {initialFilters.status === "ALL" ? " (বাতিল বাদে)" : ""}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-bold">
                      {formatBDT(sumTotal)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums font-bold">
                      {formatBDT(sumPaid)}
                    </TableCell>
                    <TableCell
                      className={
                        sumDueDec.gt(0)
                          ? "text-right tabular-nums font-bold text-destructive"
                          : "text-right tabular-nums font-bold"
                      }
                    >
                      {formatBDT(sumDueDec)}
                    </TableCell>
                    {canManage && (
                      <TableCell className="text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {sumProfit ? formatBDT(sumProfit) : "—"}
                      </TableCell>
                    )}
                    <TableCell colSpan={3} />
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                পৃষ্ঠা {toBanglaDigits(String(page))} /{" "}
                {toBanglaDigits(String(totalPages))}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => router.push(buildUrl({ page: page - 1 }))}
                >
                  আগের পৃষ্ঠা
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => router.push(buildUrl({ page: page + 1 }))}
                >
                  পরের পৃষ্ঠা
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Cancel Sale Dialog (MANAGER+ only) */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>বিক্রয় বাতিল করুন</DialogTitle>
            <DialogDescription>
              মেমো {cancelTarget?.invoiceNo} বাতিল করলে স্টক ফেরত যাবে, পেমেন্ট
              রিফান্ড হবে এবং কাস্টমারের বাকি সমন্বয় হবে।
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="sale-cancel-reason">বাতিলের কারণ *</Label>
              <Textarea
                id="sale-cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="যেমন: ভুল মেমো বা ক্রেতা পণ্য ফেরত দিয়েছেন"
                rows={3}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelTarget(null)}
                disabled={isPending}
              >
                বন্ধ করুন
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isPending}
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    বাতিল হচ্ছে...
                  </>
                ) : (
                  "নিশ্চিত বাতিল"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
