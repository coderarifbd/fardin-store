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
  AlertTriangle,
  Boxes,
  CheckCircle2,
  History,
  Loader2,
  MoreHorizontal,
  Scale,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { reconcileStockAction } from "@/actions/stock";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { LinkButton } from "@/components/ui/link-button";
import { MobileFilterSheet } from "@/components/ui/mobile-filter-sheet";
import { SearchInput } from "@/components/ui/search-input";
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
import { formatBDT, toBanglaDigits } from "@/lib/money";
import type {
  StockListItem,
  StockReconciliationResult,
} from "@/lib/services/stock";

const features = tableFeatures({});

interface StockTableProps {
  items: StockListItem[];
  totalCount: number;
  page: number;
  totalPages: number;
  totalStockValue: string | null;
  canSeeCost: boolean;
  canAdjust: boolean;
  isOwner: boolean;
  categories: Array<{ id: string; name: string }>;
  initialFilters: {
    search: string;
    categoryId: string;
    lowStock: boolean;
    zeroStock: boolean;
  };
}

export function StockTable({
  items,
  totalCount,
  page,
  totalPages,
  totalStockValue,
  canSeeCost,
  canAdjust,
  isOwner,
  categories,
  initialFilters,
}: StockTableProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [reconcileOpen, setReconcileOpen] = useState(false);
  const [reconcileResult, setReconcileResult] =
    useState<StockReconciliationResult | null>(null);
  const [isReconciling, startReconcile] = useTransition();

  const buildUrl = (
    overrides: Partial<{
      search: string;
      categoryId: string;
      lowStock: boolean;
      zeroStock: boolean;
      page: number;
    }>,
  ) => {
    const next = {
      search: overrides.search ?? initialFilters.search,
      categoryId: overrides.categoryId ?? initialFilters.categoryId,
      lowStock: overrides.lowStock ?? initialFilters.lowStock,
      zeroStock: overrides.zeroStock ?? initialFilters.zeroStock,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.categoryId) qs.set("category", next.categoryId);
    if (next.lowStock) qs.set("low", "1");
    if (next.zeroStock) qs.set("zero", "1");
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `/stock?${query}` : "/stock";
  };

  const activeFilterCount =
    (initialFilters.categoryId ? 1 : 0) +
    (initialFilters.lowStock ? 1 : 0) +
    (initialFilters.zeroStock ? 1 : 0);

  const handleReconcile = () => {
    startReconcile(async () => {
      const res = await reconcileStockAction();
      if (res.error || !res.data) {
        toast.error(res.error ?? "স্টক মিলিয়ে দেখা সম্ভব হয়নি");
        return;
      }
      setReconcileResult(res.data);
      setReconcileOpen(true);
    });
  };

  const columns = useMemo<ColumnDef<typeof features, StockListItem>[]>(() => {
    const cols: ColumnDef<typeof features, StockListItem>[] = [
      {
        id: "sku",
        header: "SKU",
        cell: ({ row }) => (
          <span className="tabular-nums text-xs text-muted-foreground">
            <HighlightedText
              text={row.original.sku}
              query={initialFilters.search}
            />
          </span>
        ),
      },
      {
        id: "name",
        header: "প্রোডাক্ট",
        cell: ({ row }) => (
          <div>
            <Link
              href={`/products/${row.original.id}`}
              className="font-medium hover:underline break-words"
            >
              <HighlightedText
                text={row.original.nameBn || row.original.name}
                query={initialFilters.search}
              />
            </Link>
            {row.original.nameBn && (
              <p className="text-xs text-muted-foreground break-words">
                <HighlightedText
                  text={row.original.name}
                  query={initialFilters.search}
                />
              </p>
            )}
          </div>
        ),
      },
      {
        id: "category",
        header: "ক্যাটাগরি",
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground sm:text-sm">
            {row.original.categoryName}
          </span>
        ),
      },
      {
        id: "stock",
        header: "বর্তমান স্টক",
        cell: ({ row }) => (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium whitespace-nowrap">
              {row.original.stockDisplay}
            </span>
            {row.original.isZeroStock ? (
              <Badge variant="destructive">স্টক শেষ</Badge>
            ) : row.original.isLowStock ? (
              <Badge
                variant="outline"
                className="border-destructive text-destructive"
              >
                কম স্টক
              </Badge>
            ) : null}
          </div>
        ),
      },
      {
        id: "baseQty",
        header: () => <span className="block text-right">বেস পরিমাণ</span>,
        cell: ({ row }) => (
          <span className="block text-right tabular-nums text-xs sm:text-sm whitespace-nowrap">
            {toBanglaDigits(row.original.stockQty)}{" "}
            {row.original.baseUnitNameBn}
          </span>
        ),
      },
    ];

    if (canSeeCost) {
      cols.push(
        {
          id: "avgCost",
          header: () => <span className="block text-right">গড় ক্রয়মূল্য</span>,
          cell: ({ row }) => (
            <span className="block text-right tabular-nums text-xs sm:text-sm whitespace-nowrap">
              {row.original.avgCost ? formatBDT(row.original.avgCost) : "—"}
            </span>
          ),
        },
        {
          id: "stockValue",
          header: () => <span className="block text-right">স্টক মূল্য</span>,
          cell: ({ row }) => (
            <span className="block text-right tabular-nums text-xs font-semibold sm:text-sm whitespace-nowrap">
              {row.original.stockValue
                ? formatBDT(row.original.stockValue)
                : "—"}
            </span>
          ),
        },
      );
    }

    cols.push({
      id: "actions",
      header: () => <span className="block text-right">হিস্টরি</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <LinkButton
            variant="outline"
            size="sm"
            href={`/stock/${row.original.id}`}
          >
            <History className="mr-1 size-3.5" />
            হিস্টরি
          </LinkButton>
        </div>
      ),
    });

    return cols;
  }, [canSeeCost, initialFilters.search]);

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const selectedCategoryName =
    categories.find((c) => c.id === initialFilters.categoryId)?.name ??
    "সব ক্যাটাগরি";

  const hasActiveFilter = Boolean(
    initialFilters.search ||
      initialFilters.categoryId ||
      initialFilters.lowStock ||
      initialFilters.zeroStock,
  );

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">স্টক</h1>
          <p className="text-sm text-muted-foreground">
            মোট {toBanglaDigits(String(totalCount))} টি সক্রিয় প্রোডাক্ট
          </p>
        </div>
        <div className="flex items-center gap-2">
          {isOwner && (
            <>
              <Button
                type="button"
                variant="outline"
                className="hidden md:inline-flex"
                onClick={handleReconcile}
                disabled={isReconciling}
              >
                {isReconciling ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <Scale className="mr-1.5 size-4" />
                )}
                স্টক মিলিয়ে দেখুন
              </Button>
              <div className="md:hidden">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="অন্যান্য অপশন"
                      />
                    }
                  >
                    <MoreHorizontal className="size-5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      onClick={handleReconcile}
                      disabled={isReconciling}
                    >
                      <Scale className="mr-2 size-4" />
                      স্টক মিলিয়ে দেখুন
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}
          {canAdjust && (
            <LinkButton href="/stock/adjust" className="h-11 md:h-9">
              <SlidersHorizontal className="mr-1.5 size-4" />
              স্টক সমন্বয়
            </LinkButton>
          )}
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex items-center gap-2">
            <SearchInput
              value={searchInput}
              onValueChange={setSearchInput}
              onDebouncedChange={(next) => {
                router.replace(buildUrl({ search: next, page: 1 }));
              }}
              placeholder="নাম, ব্র্যান্ড বা SKU…"
              containerClassName="flex-1 md:max-w-md"
            />

            <MobileFilterSheet
              activeCount={activeFilterCount}
              title="স্টক ফিল্টার"
              onReset={() => {
                router.push(
                  buildUrl({
                    categoryId: "",
                    lowStock: false,
                    zeroStock: false,
                    page: 1,
                  }),
                );
              }}
            >
              <Select
                value={initialFilters.categoryId || "__ALL__"}
                onValueChange={(val) => {
                  router.push(
                    buildUrl({
                      categoryId: !val || val === "__ALL__" ? "" : val,
                      page: 1,
                    }),
                  );
                }}
              >
                <SelectTrigger className="w-full md:w-44">
                  <span className="truncate">{selectedCategoryName}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব ক্যাটাগরি</SelectItem>
                  {categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Button
                type="button"
                className="h-11 w-full md:h-9 md:w-auto"
                variant={initialFilters.lowStock ? "destructive" : "outline"}
                onClick={() =>
                  router.push(
                    buildUrl({
                      lowStock: !initialFilters.lowStock,
                      page: 1,
                    }),
                  )
                }
              >
                কম স্টক
              </Button>

              <Button
                type="button"
                className="h-11 w-full md:h-9 md:w-auto"
                variant={initialFilters.zeroStock ? "destructive" : "outline"}
                onClick={() =>
                  router.push(
                    buildUrl({
                      zeroStock: !initialFilters.zeroStock,
                      page: 1,
                    }),
                  )
                }
              >
                শূন্য স্টক
              </Button>

              {hasActiveFilter && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="hidden md:inline-flex"
                  onClick={() => {
                    setSearchInput("");
                    router.push("/stock");
                  }}
                >
                  রিসেট
                </Button>
              )}
            </MobileFilterSheet>
          </div>
        </CardContent>
      </Card>

      {/* Table / Mobile Cards */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center justify-between gap-2 text-base">
            <span className="flex items-center gap-2">
              <Boxes className="size-4" />
              মজুদ তালিকা
            </span>
            {canSeeCost && totalStockValue !== null && (
              <span className="text-xs font-semibold tabular-nums text-muted-foreground md:hidden">
                মোট: {formatBDT(totalStockValue)}
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground px-4">
              <Boxes className="mb-2 size-10 opacity-40" />
              <p className="text-sm font-medium">
                {initialFilters.search.trim()
                  ? `কোনো ফলাফল নেই — “${initialFilters.search.trim()}”`
                  : "কোনো প্রোডাক্ট পাওয়া যায়নি"}
              </p>
              <p className="text-xs">ফিল্টার পরিবর্তন করে আবার চেষ্টা করুন</p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-lg border bg-card p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/products/${item.id}`}
                          className="block break-words text-sm font-semibold leading-snug hover:underline"
                        >
                          <HighlightedText
                            text={item.nameBn || item.name}
                            query={initialFilters.search}
                          />
                        </Link>
                        <p className="mt-0.5 truncate text-xs text-muted-foreground">
                          <span className="tabular-nums">
                            <HighlightedText
                              text={item.sku}
                              query={initialFilters.search}
                            />
                          </span>
                          {" · "}
                          {item.categoryName}
                        </p>
                      </div>
                      <LinkButton
                        variant="outline"
                        size="sm"
                        className="h-9 shrink-0"
                        href={`/stock/${item.id}`}
                      >
                        <History className="mr-1 size-3.5" />
                        হিস্টরি
                      </LinkButton>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold">{item.stockDisplay}</span>
                        {item.isZeroStock ? (
                          <Badge variant="destructive" className="text-[10px]">
                            স্টক শেষ
                          </Badge>
                        ) : item.isLowStock ? (
                          <Badge
                            variant="outline"
                            className="border-destructive text-[10px] text-destructive"
                          >
                            কম স্টক
                          </Badge>
                        ) : null}
                      </div>
                      {canSeeCost && item.stockValue && (
                        <span className="whitespace-nowrap font-semibold tabular-nums">
                          {formatBDT(item.stockValue)}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden overflow-x-auto md:block">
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
                  {canSeeCost && totalStockValue !== null && (
                    <TableFooter>
                      <TableRow>
                        <TableCell colSpan={6} className="text-right font-bold">
                          মোট স্টক মূল্য (ফিল্টারকৃত সব প্রোডাক্ট):
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-bold whitespace-nowrap">
                          {formatBDT(totalStockValue)}
                        </TableCell>
                        <TableCell />
                      </TableRow>
                    </TableFooter>
                  )}
                </Table>
              </div>
            </>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-sm">
              <span className="text-muted-foreground">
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
                  আগের পাতা
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => router.push(buildUrl({ page: page + 1 }))}
                >
                  পরের পাতা
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Stock Reconciliation Dialog (OWNER) */}
      <Dialog open={reconcileOpen} onOpenChange={setReconcileOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Scale className="size-5" />
              স্টক মিলিয়ে দেখার ফলাফল
            </DialogTitle>
            <DialogDescription>
              প্রতিটি প্রোডাক্টের ক্যাশড স্টক (products.stockQty) এবং স্টক
              মুভমেন্টের যোগফল তুলনা করা হয়েছে।
            </DialogDescription>
          </DialogHeader>

          {reconcileResult && (
            <div className="space-y-4">
              {reconcileResult.mismatchCount === 0 ? (
                <div className="flex items-center gap-3 rounded-lg border border-emerald-300 bg-emerald-50/60 p-4 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <CheckCircle2 className="size-6 shrink-0" />
                  <div>
                    <p className="font-semibold">সব প্রোডাক্টের স্টক সঠিক আছে!</p>
                    <p className="text-xs">
                      মোট {toBanglaDigits(String(reconcileResult.totalChecked))}{" "}
                      টি প্রোডাক্ট যাচাই করা হয়েছে — কোনো অমিল পাওয়া যায়নি।
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                    <AlertTriangle className="size-5 shrink-0" />
                    <span>
                      মোট {toBanglaDigits(String(reconcileResult.mismatchCount))}{" "}
                      টি প্রোডাক্টে অমিল পাওয়া গেছে!
                    </span>
                  </div>
                  <div className="max-h-72 overflow-y-auto rounded-md border">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>প্রোডাক্ট</TableHead>
                          <TableHead className="text-right">ক্যাশড স্টক</TableHead>
                          <TableHead className="text-right">মুভমেন্ট যোগফল</TableHead>
                          <TableHead className="text-right">পার্থক্য</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {reconcileResult.mismatches.map((m) => (
                          <TableRow key={m.productId}>
                            <TableCell>
                              <Link
                                href={`/stock/${m.productId}`}
                                className="font-medium hover:underline"
                                onClick={() => setReconcileOpen(false)}
                              >
                                {m.nameBn || m.name}
                              </Link>
                              <p className="tabular-nums text-xs text-muted-foreground">
                                {m.sku}
                              </p>
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-sm">
                              {toBanglaDigits(m.cachedQty)} {m.baseUnitNameBn}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-sm">
                              {toBanglaDigits(m.movementsSum)}{" "}
                              {m.baseUnitNameBn}
                            </TableCell>
                            <TableCell className="text-right tabular-nums text-sm font-bold text-destructive">
                              {toBanglaDigits(m.diff)} {m.baseUnitNameBn}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setReconcileOpen(false)}
            >
              বন্ধ করুন
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
