"use client";

import { useMemo, useState, useTransition } from "react";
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
  Pencil,
  Plus,
  Search,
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

  const handleFilterSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(
      buildUrl({
        from: fromInput,
        to: toInput,
        search: searchInput,
        page: 1,
      }),
    );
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
          <Badge variant="outline">{row.original.categoryName}</Badge>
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
            {row.original.note ?? "—"}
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
  }, [canManage]);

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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">খরচ</h1>
          <p className="text-sm text-muted-foreground">
            {canManage
              ? "দোকানের পরিচালন খরচ (পণ্য ক্রয় এর অন্তর্ভুক্ত নয়)"
              : "আপনার এন্ট্রিকৃত দৈনন্দিন খরচের তালিকা"}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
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
          <Button type="button" onClick={openAddDialog}>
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
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>আজকের খরচ</CardDescription>
            <CardTitle className="tabular-nums text-2xl">
              {formatBDT(todayTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>এই মাসের খরচ</CardDescription>
            <CardTitle className="tabular-nums text-2xl">
              {formatBDT(monthTotal)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>নির্বাচিত সময়ে খাত অনুযায়ী খরচ</CardDescription>
            <CardTitle className="tabular-nums text-lg">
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
                    <span className="tabular-nums font-medium">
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
          <form
            onSubmit={handleFilterSubmit}
            className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="size-4 text-muted-foreground" />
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
            </div>

            <div className="flex flex-wrap items-center gap-2">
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
                <SelectTrigger className="w-40">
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
                  <SelectTrigger className="w-36">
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

              <div className="relative w-44">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="নোট খুঁজুন..."
                  className="pl-8"
                />
              </div>

              <Button type="submit" variant="secondary">
                ফিল্টার
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {/* Expenses Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="size-4" />
            খরচের তালিকা ({toBanglaDigits(String(totalCount))} টি)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
              <Wallet className="mb-2 size-10 opacity-40" />
              <p className="text-sm font-medium">কোনো খরচ পাওয়া যায়নি</p>
              <p className="text-xs">তারিখ বা ফিল্টার পরিবর্তন করে দেখুন</p>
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
