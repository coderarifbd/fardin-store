"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  tableFeatures,
  useTable,
  type ColumnDef,
} from "@tanstack/react-table";
import { Calendar, Eye, Pencil, Plus, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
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
import type { DocStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
import type {
  PurchaseFormSupplierOption,
  PurchaseListItem,
} from "@/lib/services/purchase";

const features = tableFeatures({});

const STATUS_LABELS_BN: Record<DocStatus, string> = {
  DRAFT: "খসড়া",
  POSTED: "পোস্টেড",
  CANCELLED: "বাতিল",
};

const STATUS_FILTER_LABELS: Record<"ALL" | DocStatus, string> = {
  ALL: "সব স্ট্যাটাস",
  POSTED: "পোস্টেড",
  DRAFT: "খসড়া",
  CANCELLED: "বাতিল",
};

interface PurchasesTableProps {
  items: PurchaseListItem[];
  totalCount: number;
  page: number;
  totalPages: number;
  sumTotal: string;
  sumPaid: string;
  sumDue: string;
  suppliers: PurchaseFormSupplierOption[];
  initialFilters: {
    from: string;
    to: string;
    supplierId: string;
    status: "ALL" | DocStatus;
    search: string;
  };
}

export function PurchasesTable({
  items,
  totalCount,
  page,
  totalPages,
  sumTotal,
  sumPaid,
  sumDue,
  suppliers,
  initialFilters,
}: PurchasesTableProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [fromInput, setFromInput] = useState(initialFilters.from);
  const [toInput, setToInput] = useState(initialFilters.to);

  const buildUrl = (
    overrides: Partial<{
      from: string;
      to: string;
      supplierId: string;
      status: "ALL" | DocStatus;
      search: string;
      page: number;
    }>,
  ) => {
    const next = {
      from: overrides.from ?? initialFilters.from,
      to: overrides.to ?? initialFilters.to,
      supplierId: overrides.supplierId ?? initialFilters.supplierId,
      status: overrides.status ?? initialFilters.status,
      search: overrides.search ?? initialFilters.search,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.from) qs.set("from", next.from);
    if (next.to) qs.set("to", next.to);
    if (next.supplierId) qs.set("supplier", next.supplierId);
    if (next.status !== "ALL") qs.set("status", next.status);
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `/purchases?${query}` : "/purchases";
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

  const columns = useMemo<ColumnDef<typeof features, PurchaseListItem>[]>(
    () => [
      {
        id: "date",
        header: "তারিখ",
        cell: ({ row }) => (
          <span className="whitespace-nowrap text-xs sm:text-sm">
            {formatDateBn(row.original.date)}
          </span>
        ),
      },
      {
        id: "invoiceNo",
        header: "ইনভয়েস নং",
        cell: ({ row }) => (
          <div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Link
                href={`/purchases/${row.original.id}`}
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
            {row.original.supplierMemoNo && (
              <div className="text-xs text-muted-foreground">
                মেমো: {row.original.supplierMemoNo}
              </div>
            )}
          </div>
        ),
      },
      {
        id: "supplier",
        header: "সাপ্লায়ার",
        cell: ({ row }) => (
          <Link
            href={`/suppliers/${row.original.supplierId}`}
            className="text-sm hover:underline"
          >
            {row.original.supplierName}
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
        header: () => <span className="block text-right">পরিশোধ</span>,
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
          const dueDec = toDec(row.original.due);
          return (
            <span
              className={
                dueDec.gt(0) && row.original.status !== "CANCELLED"
                  ? "block text-right tabular-nums text-xs font-semibold text-destructive sm:text-sm"
                  : "block text-right tabular-nums text-xs sm:text-sm"
              }
            >
              {formatBDT(dueDec)}
            </span>
          );
        },
      },
      {
        id: "status",
        header: "স্ট্যাটাস",
        cell: ({ row }) => {
          const s = row.original.status;
          return (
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
          );
        },
      },
      {
        id: "actions",
        header: () => <span className="block text-right">অ্যাকশন</span>,
        cell: ({ row }) => (
          <div className="flex justify-end gap-1">
            <LinkButton
              variant="outline"
              size="sm"
              href={`/purchases/${row.original.id}`}
              title="বিস্তারিত দেখুন"
            >
              <Eye className="size-3.5" />
              <span className="hidden lg:inline">দেখুন</span>
            </LinkButton>
            {(row.original.status === "DRAFT" ||
              row.original.canEditPosted) && (
              <LinkButton
                variant="outline"
                size="sm"
                href={`/purchases/${row.original.id}/edit`}
                title={
                  row.original.status === "DRAFT"
                    ? "খসড়া সম্পাদনা"
                    : "ক্রয় এডিট"
                }
              >
                <Pencil className="size-3.5" />
              </LinkButton>
            )}
          </div>
        ),
      },
    ],
    [],
  );

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const selectedSupplierLabel = initialFilters.supplierId
    ? (suppliers.find((s) => s.id === initialFilters.supplierId)?.name ??
      "সব সাপ্লায়ার")
    : "সব সাপ্লায়ার";

  const sumDueDec = toDec(sumDue);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ক্রয় তালিকা</h1>
          <p className="text-sm text-muted-foreground">
            সাপ্লায়ার থেকে পণ্য ক্রয় ও স্টক ইন (Purchases)
          </p>
        </div>

        <LinkButton
          href="/purchases/new"
          className="w-full sm:w-auto"
        >
          <Plus className="mr-1.5 size-4" />
          নতুন ক্রয়
        </LinkButton>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            ক্রয় ({toBanglaDigits(String(totalCount))})
          </CardTitle>

          <form onSubmit={handleFilterSubmit} className="mt-3 space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="ইনভয়েস বা মেমো নং দিয়ে খুঁজুন..."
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
                value={initialFilters.supplierId || "__ALL__"}
                onValueChange={(val) => {
                  router.push(
                    buildUrl({
                      supplierId: val === "__ALL__" ? "" : (val ?? ""),
                      page: 1,
                    }),
                  );
                }}
              >
                <SelectTrigger className="w-full sm:w-52">
                  <span className="truncate">{selectedSupplierLabel}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব সাপ্লায়ার</SelectItem>
                  {suppliers.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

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
                <SelectTrigger className="w-full sm:w-40">
                  <span>{STATUS_FILTER_LABELS[initialFilters.status]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">সব স্ট্যাটাস</SelectItem>
                  <SelectItem value="POSTED">পোস্টেড</SelectItem>
                  <SelectItem value="DRAFT">খসড়া</SelectItem>
                  <SelectItem value="CANCELLED">বাতিল</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </form>
        </CardHeader>

        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
              <p className="text-sm font-medium">কোনো ক্রয় পাওয়া যায়নি</p>
              <p className="mt-1 text-xs text-muted-foreground">
                তারিখ বা ফিল্টার পরিবর্তন করুন অথবা নতুন ক্রয় যোগ করুন।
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
                    <TableCell colSpan={2} />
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
    </div>
  );
}
