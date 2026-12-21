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
  CalendarClock,
  FolderKanban,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { cancelExpenseAction } from "@/actions/expenses";
import { ExpenseFormDialog } from "@/components/forms/expense-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
import { Textarea } from "@/components/ui/textarea";
import type { DocStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits } from "@/lib/money";
import type {
  CategoryBreakdownItem,
  ExpenseListItem,
  RecurringExpenseItem,
} from "@/lib/services/expenses";

const features = tableFeatures({});

const STATUS_LABELS_BN: Record<DocStatus, string> = {
  DRAFT: "খসড়া",
  POSTED: "পোস্টেড",
  CANCELLED: "বাতিল",
};

interface ExpensesViewProps {
  items: ExpenseListItem[];
  totalCount: number;
  page: number;
  totalPages: number;
  rangeTotal: string;
  todayTotal: string;
  monthTotal: string;
  categoryBreakdown: CategoryBreakdownItem[];
  pendingRecurring: RecurringExpenseItem[];
  currentMonth: string;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
  isOwner: boolean;
  canManage: boolean;
  initialFilters: {
    from: string;
    to: string;
    categoryId: string;
    accountId: string;
    search: string;
  };
}

export function ExpensesView({
  items,
  totalCount,
  page,
  totalPages,
  rangeTotal,
  todayTotal,
  monthTotal,
  categoryBreakdown,
  pendingRecurring,
  currentMonth,
  categories,
  accounts,
  isOwner,
  canManage,
  initialFilters,
}: ExpensesViewProps) {
  const router = useRouter();
  const [fromInput, setFromInput] = useState(initialFilters.from);
  const [toInput, setToInput] = useState(initialFilters.to);
  const [searchInput, setSearchInput] = useState(initialFilters.search);

  const [formOpen, setFormOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseListItem | null>(
    null,
  );
  const [prefillRecurring, setPrefillRecurring] = useState<{
    item: RecurringExpenseItem;
    yearMonth: string;
  } | null>(null);

  const [cancelTarget, setCancelTarget] = useState<ExpenseListItem | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  const buildUrl = (
    overrides: Partial<{
      from: string;
      to: string;
      categoryId: string;
      accountId: string;
      search: string;
      page: number;
    }>,
  ) => {
    const next = {
      from: overrides.from ?? initialFilters.from,
      to: overrides.to ?? initialFilters.to,
      categoryId: overrides.categoryId ?? initialFilters.categoryId,
      accountId: overrides.accountId ?? initialFilters.accountId,
      search: overrides.search ?? initialFilters.search,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.from) qs.set("from", next.from);
    if (next.to) qs.set("to", next.to);
    if (next.categoryId) qs.set("category", next.categoryId);
    if (canManage && next.accountId) qs.set("account", next.accountId);
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `/expenses?${query}` : "/expenses";
  };

  const activeFilterCount =
    (initialFilters.categoryId ? 1 : 0) +
    (canManage && initialFilters.accountId ? 1 : 0);

  const applyDateRange = (nextFrom: string, nextTo: string) => {
    router.push(buildUrl({ from: nextFrom, to: nextTo, page: 1 }));
  };

  const openAddDialog = () => {
    setEditingExpense(null);
    setPrefillRecurring(null);
    setFormOpen(true);
  };

  const openEditDialog = (item: ExpenseListItem) => {
    setPrefillRecurring(null);
    setEditingExpense(item);
    setFormOpen(true);
  };

  const openPayRecurring = (rec: RecurringExpenseItem) => {
    setEditingExpense(null);
    setPrefillRecurring({ item: rec, yearMonth: currentMonth });
    setFormOpen(true);
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const res = await cancelExpenseAction({
        id: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("খরচ বাতিল করা হয়েছে এবং অ্যাকাউন্ট ব্যালেন্স পুনরুদ্ধার হয়েছে");
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    });
  };

  const columns = useMemo<ColumnDef<typeof features, ExpenseListItem>[]>(() => {
    const cols: ColumnDef<typeof features, ExpenseListItem>[] = [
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
        id: "category",
        header: "খাত",
        cell: ({ row }) => (
          <Badge variant="outline">
            <HighlightedText
              text={row.original.categoryName}
              query={initialFilters.search}
            />
          </Badge>
        ),
      },
      {
        id: "amount",
        header: () => <span className="block text-right">পরিমাণ</span>,
        cell: ({ row }) => (
          <span
            className={
              row.original.status === "CANCELLED"
                ? "block text-right tabular-nums text-sm line-through text-muted-foreground"
                : "block text-right tabular-nums text-sm font-semibold"
            }
          >
            {formatBDT(row.original.amount)}
          </span>
        ),
      },
      {
        id: "account",
        header: "অ্যাকাউন্ট",
        cell: ({ row }) => (
          <span className="text-xs sm:text-sm">{row.original.accountName}</span>
        ),
      },
      {
        id: "note",
        header: "নোট",
        cell: ({ row }) => (
          <span className="block max-w-xs truncate text-xs text-muted-foreground sm:text-sm">
            {row.original.note ? (
              <HighlightedText
                text={row.original.note}
                query={initialFilters.search}
              />
            ) : (
              "—"
            )}
          </span>
        ),
      },
      {
        id: "createdBy",
        header: "এন্ট্রি করেছেন",
        cell: ({ row }) => (
          <span className="text-xs text-muted-foreground">
            {row.original.createdByName}
          </span>
        ),
      },
      {
        id: "status",
        header: "স্ট্যাটাস",
        cell: ({ row }) => (
          <Badge
            variant={
              row.original.status === "POSTED" ? "secondary" : "destructive"
            }
          >
            {STATUS_LABELS_BN[row.original.status]}
          </Badge>
        ),
      },
    ];

    if (canManage) {
      cols.push({
        id: "actions",
        header: () => <span className="block text-right">অ্যাকশন</span>,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex justify-end gap-1">
              {item.canEdit && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => openEditDialog(item)}
                  title="আজকের এন্ট্রি সম্পাদনা"
                >
                  <Pencil className="size-3.5" />
                </Button>
              )}
              {item.canCancel && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setCancelTarget(item);
                    setCancelReason("");
                  }}
                  title="খরচ বাতিল করুন"
                >
                  <Ban className="size-3.5 text-destructive" />
                </Button>
              )}
            </div>
          );
        },
      });
    }

    return cols;
  }, [canManage, initialFilters.search]);

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const selectedCategoryName =
    categories.find((c) => c.id === initialFilters.categoryId)?.name ??
    "সব খাত";
  const selectedAccountName =
    accounts.find((a) => a.id === initialFilters.accountId)?.name ??
    "সব অ্যাকাউন্ট";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">খরচ</h1>
          <p className="text-sm text-muted-foreground">
            {canManage
              ? "দোকানের পরিচালন খরচ (পণ্য ক্রয় এর অন্তর্ভুক্ত নয়)"
              : "আপনার এন্ট্রিকৃত দৈনন্দিন খরচের তালিকা"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 md:flex">
            {canManage && (
              <LinkButton variant="outline" href="/expenses/categories">
                <FolderKanban className="mr-1.5 size-4" />
                খরচের খাত
              </LinkButton>
            )}
            {isOwner && (
              <LinkButton variant="outline" href="/expenses/recurring">
                <CalendarClock className="mr-1.5 size-4" />
                নিয়মিত খরচ
              </LinkButton>
            )}
          </div>

          {(canManage || isOwner) && (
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
                  {canManage && (
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<Link href="/expenses/categories" />}
                    >
                      <FolderKanban className="mr-2 size-4" />
                      খরচের খাত
                    </DropdownMenuItem>
                  )}
                  {isOwner && (
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<Link href="/expenses/recurring" />}
                    >
                      <CalendarClock className="mr-2 size-4" />
                      নিয়মিত খরচ
                    </DropdownMenuItem>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}

          <Button type="button" onClick={openAddDialog} className="h-11 md:h-9">
            <Plus className="mr-1.5 size-4" />
            নতুন খরচ
          </Button>
        </div>
      </div>

      {/* Pending Recurring Expenses This Month */}
      {canManage && pendingRecurring.length > 0 && (
        <Card className="border-amber-400/60 bg-amber-50/40 dark:bg-amber-950/20">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-base text-amber-800 dark:text-amber-300">
              <CalendarClock className="size-4" />
              এই মাসে বাকি থাকা নিয়মিত খরচ (
              {toBanglaDigits(String(pendingRecurring.length))} টি)
            </CardTitle>
            <CardDescription>
              পরিশোধ করতে এক ক্লিকে &ldquo;পরিশোধ করুন&rdquo; বাটনে ক্লিক করুন
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {pendingRecurring.map((rec) => (
              <div
                key={rec.id}
                className="flex items-center justify-between gap-2 rounded-lg border bg-background p-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{rec.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {rec.categoryName} • প্রতি মাসের{" "}
                    {toBanglaDigits(String(rec.dayOfMonth))} তারিখ
                  </p>
                  <p className="mt-0.5 tabular-nums text-sm font-bold text-destructive">
                    {formatBDT(rec.amount)}
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => openPayRecurring(rec)}
                >
                  পরিশোধ করুন
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Summary Cards & Category Breakdown */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">আজকের খরচ</CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold sm:text-2xl">
              {formatBDT(todayTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">এই মাসের খরচ</CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold sm:text-2xl">
              {formatBDT(monthTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="col-span-2 lg:col-span-1">
          <CardHeader className="pb-2">
            <CardDescription>নির্বাচিত সময়ে খাত অনুযায়ী খরচ</CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg">
              মোট: {formatBDT(rangeTotal)}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {categoryBreakdown.length === 0 ? (
              <p className="text-xs text-muted-foreground">কোনো খরচ নেই</p>
            ) : (
              <div className="max-h-24 space-y-1 overflow-y-auto text-xs">
                {categoryBreakdown.map((b) => (
                  <div
                    key={b.categoryId}
                    className="flex items-center justify-between gap-2"
                  >
                    <span className="truncate text-muted-foreground">
                      {b.categoryName}
                    </span>
                    <span className="whitespace-nowrap tabular-nums font-medium">
                      {formatBDT(b.total)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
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
              placeholder="খরচ খুঁজুন…"
              containerClassName="flex-1"
            />

            <MobileFilterSheet
              activeCount={activeFilterCount}
              title="খরচ ফিল্টার"
              onReset={() => {
                router.push(
                  buildUrl({ categoryId: "", accountId: "", page: 1 }),
                );
              }}
            >
              <div className="flex flex-col gap-2 md:flex-row md:items-center">
                <div className="flex items-center gap-1.5">
                  <Calendar className="hidden size-4 text-muted-foreground md:block" />
                  <Input
                    type="date"
                    value={fromInput}
                    onChange={(e) => {
                      setFromInput(e.target.value);
                      applyDateRange(e.target.value, toInput);
                    }}
                    className="flex-1 md:w-36"
                  />
                  <span className="text-xs text-muted-foreground">থেকে</span>
                  <Input
                    type="date"
                    value={toInput}
                    onChange={(e) => {
                      setToInput(e.target.value);
                      applyDateRange(fromInput, e.target.value);
                    }}
                    className="flex-1 md:w-36"
                  />
                </div>

                <Select
                  value={initialFilters.categoryId || "__ALL__"}
                  onValueChange={(v) => {
                    router.push(
                      buildUrl({
                        categoryId: !v || v === "__ALL__" ? "" : v,
                        page: 1,
                      }),
                    );
                  }}
                >
                  <SelectTrigger className="w-full md:w-40">
                    <span className="truncate">{selectedCategoryName}</span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__ALL__">সব খাত</SelectItem>
                    {categories.map((cat) => (
                      <SelectItem key={cat.id} value={cat.id}>
                        {cat.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                {canManage && (
                  <Select
                    value={initialFilters.accountId || "__ALL__"}
                    onValueChange={(v) => {
                      router.push(
                        buildUrl({
                          accountId: !v || v === "__ALL__" ? "" : v,
                          page: 1,
                        }),
                      );
                    }}
                  >
                    <SelectTrigger className="w-full md:w-36">
                      <span className="truncate">{selectedAccountName}</span>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__ALL__">সব অ্যাকাউন্ট</SelectItem>
                      {accounts.map((acc) => (
                        <SelectItem key={acc.id} value={acc.id}>
                          {acc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </div>
            </MobileFilterSheet>
          </div>
        </CardContent>
      </Card>

      {/* Expenses Table / Mobile Cards */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="size-4" />
            খরচের তালিকা ({toBanglaDigits(String(totalCount))} টি)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground px-4">
              <Wallet className="mb-2 size-10 opacity-40" />
              <p className="text-sm font-medium">
                {initialFilters.search.trim()
                  ? `কোনো ফলাফল নেই — “${initialFilters.search.trim()}”`
                  : "কোনো খরচ পাওয়া যায়নি"}
              </p>
              <p className="text-xs">তারিখ বা ফিল্টার পরিবর্তন করে দেখুন</p>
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
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline" className="text-xs">
                            <HighlightedText
                              text={item.categoryName}
                              query={initialFilters.search}
                            />
                          </Badge>
                          <Badge
                            variant={
                              item.status === "POSTED"
                                ? "secondary"
                                : "destructive"
                            }
                            className="text-[10px]"
                          >
                            {STATUS_LABELS_BN[item.status]}
                          </Badge>
                        </div>
                        {item.note && (
                          <p className="mt-1 break-words text-sm">
                            <HighlightedText
                              text={item.note}
                              query={initialFilters.search}
                            />
                          </p>
                        )}
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {formatDateBn(item.date)} · {item.accountName} ·{" "}
                          {item.createdByName}
                        </p>
                      </div>

                      {canManage && (item.canEdit || item.canCancel) && (
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-10 shrink-0 -mr-1.5 -mt-1"
                                aria-label="অ্যাকশন"
                              />
                            }
                          >
                            <MoreHorizontal className="size-5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-40">
                            {item.canEdit && (
                              <DropdownMenuItem
                                onClick={() => openEditDialog(item)}
                              >
                                <Pencil className="mr-2 size-4" />
                                সম্পাদনা
                              </DropdownMenuItem>
                            )}
                            {item.canCancel && (
                              <DropdownMenuItem
                                onClick={() => {
                                  setCancelTarget(item);
                                  setCancelReason("");
                                }}
                                className="text-destructive focus:text-destructive"
                              >
                                <Ban className="mr-2 size-4" />
                                বাতিল করুন
                              </DropdownMenuItem>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>

                    <div className="flex justify-end border-t pt-2">
                      <span
                        className={
                          item.status === "CANCELLED"
                            ? "whitespace-nowrap tabular-nums text-sm line-through text-muted-foreground"
                            : "whitespace-nowrap tabular-nums text-sm font-bold"
                        }
                      >
                        {formatBDT(item.amount)}
                      </span>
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
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={2} className="text-right font-bold">
                        মোট (পোস্টেড খরচ):
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-bold">
                        {formatBDT(rangeTotal)}
                      </TableCell>
                      <TableCell colSpan={canManage ? 5 : 4} />
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </>
          )}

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

      {/* Add / Edit Expense Dialog */}
      <ExpenseFormDialog
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open);
          if (!open) {
            setEditingExpense(null);
            setPrefillRecurring(null);
          }
        }}
        editingExpense={editingExpense}
        prefillRecurring={prefillRecurring}
      />

      {/* Cancel Expense Dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>খরচ বাতিল করুন</DialogTitle>
            <DialogDescription>
              {cancelTarget
                ? `${cancelTarget.categoryName} — ${formatBDT(cancelTarget.amount)} বাতিল করলে ${cancelTarget.accountName} অ্যাকাউন্টের ব্যালেন্স পুনরুদ্ধার হবে।`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="exp-cancel-reason">বাতিলের কারণ *</Label>
              <Textarea
                id="exp-cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="বাতিলের কারণ লিখুন"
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
              <Button type="submit" variant="destructive" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                নিশ্চিত বাতিল
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
