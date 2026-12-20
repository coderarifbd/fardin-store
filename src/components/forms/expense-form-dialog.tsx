"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Wallet } from "lucide-react";
import { toast } from "sonner";
import {
  createExpenseAction,
  getExpenseFormContextAction,
  updateExpenseAction,
} from "@/actions/expenses";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatBDT, round2, sub, toDec } from "@/lib/money";
import type {
  ExpenseFormContextData,
  ExpenseListItem,
  RecurringExpenseItem,
} from "@/lib/services/expenses";

interface ExpenseFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingExpense?: ExpenseListItem | null;
  prefillRecurring?: {
    item: RecurringExpenseItem;
    yearMonth: string;
  } | null;
}

export function ExpenseFormDialog({
  open,
  onOpenChange,
  editingExpense = null,
  prefillRecurring = null,
}: ExpenseFormDialogProps) {
  const router = useRouter();
  const isEditing = Boolean(editingExpense);

  const [loading, setLoading] = useState(false);
  const [context, setContext] = useState<ExpenseFormContextData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [date, setDate] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [accountId, setAccountId] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!open) return;
    let active = true;

    const load = async () => {
      setLoading(true);
      setLoadError(null);
      const res = await getExpenseFormContextAction();
      if (!active) return;
      setLoading(false);

      if (res.error || !res.context) {
        setLoadError(res.error ?? "খরচের তথ্য লোড করা যায়নি");
        setContext(null);
        return;
      }

      const ctx = res.context;
      setContext(ctx);

      const defaultCash =
        ctx.accounts.find((a) => a.type === "CASH")?.id ??
        ctx.accounts[0]?.id ??
        "";

      if (editingExpense) {
        setDate(editingExpense.dateYmd);
        setCategoryId(editingExpense.categoryId);
        setAccountId(editingExpense.accountId);
        setAmount(editingExpense.amount);
        setNote(editingExpense.note ?? "");
      } else if (prefillRecurring) {
        setDate(ctx.todayYmd);
        setCategoryId(prefillRecurring.item.categoryId);
        setAccountId(prefillRecurring.item.accountId || defaultCash);
        setAmount(prefillRecurring.item.amount);
        setNote(
          prefillRecurring.item.note
            ? `${prefillRecurring.item.name} — ${prefillRecurring.item.note}`
            : prefillRecurring.item.name,
        );
      } else {
        setDate(ctx.todayYmd);
        setCategoryId(ctx.categories[0]?.id ?? "");
        setAccountId(defaultCash);
        setAmount("");
        setNote("");
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [open, editingExpense, prefillRecurring]);

  const selectedCategory = context?.categories.find((c) => c.id === categoryId);
  const selectedAccount = context?.accounts.find((a) => a.id === accountId);

  // Warn (not block) if account balance goes negative
  const enteredAmountDec =
    amount.trim() && !Number.isNaN(Number(amount)) && Number(amount) > 0
      ? round2(amount)
      : null;

  const willGoNegative = (() => {
    if (!selectedAccount || selectedAccount.balance === null || !enteredAmountDec) {
      return false;
    }
    const baseBal =
      isEditing && editingExpense && editingExpense.accountId === selectedAccount.id
        ? round2(sub(toDec(selectedAccount.balance), toDec(editingExpense.amount).negated()))
        : toDec(selectedAccount.balance);
    return sub(baseBal, enteredAmountDec).lt(0);
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!context) return;

    if (!categoryId) {
      toast.error("খরচের খাত নির্বাচন করুন");
      return;
    }
    if (!accountId) {
      toast.error("অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }
    if (!enteredAmountDec || enteredAmountDec.lte(0)) {
      toast.error("টাকার পরিমাণ শূন্যের বেশি হতে হবে");
      return;
    }

    if (context.isCashier && enteredAmountDec.gt(round2(context.cashierLimit))) {
      toast.error(
        `ক্যাশিয়ার সর্বোচ্চ ${formatBDT(context.cashierLimit)} পর্যন্ত খরচ এন্ট্রি করতে পারবেন`,
      );
      return;
    }

    startTransition(async () => {
      if (isEditing && editingExpense) {
        const res = await updateExpenseAction({
          id: editingExpense.id,
          categoryId,
          accountId,
          amount: enteredAmountDec.toFixed(2),
          note: note.trim() || undefined,
        });
        if (res.error) {
          toast.error(res.error);
          return;
        }
        toast.success("খরচ আপডেট করা হয়েছে");
        if (res.wentNegative) {
          toast.warning("সতর্কতা: নির্বাচিত অ্যাকাউন্টের ব্যালেন্স নেগেটিভ হয়েছে");
        }
        onOpenChange(false);
        router.refresh();
        return;
      }

      const res = await createExpenseAction({
        date,
        categoryId,
        accountId,
        amount: enteredAmountDec.toFixed(2),
        note: note.trim() || undefined,
        recurringExpenseId: prefillRecurring?.item.id,
        recurringMonth: prefillRecurring?.yearMonth,
      });

      if (res.error || !res.result) {
        toast.error(res.error ?? "খরচ সংরক্ষণ করা যায়নি");
        return;
      }

      toast.success("খরচ সফলভাবে সংরক্ষিত হয়েছে");
      if (res.result.wentNegative) {
        toast.warning("সতর্কতা: নির্বাচিত অ্যাকাউন্টের ব্যালেন্স নেগেটিভ হয়েছে");
      }
      onOpenChange(false);
      router.refresh();
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Wallet className="size-4" />
            {isEditing
              ? "খরচ সম্পাদনা (আজকের এন্ট্রি)"
              : prefillRecurring
                ? `নিয়মিত খরচ পরিশোধ — ${prefillRecurring.item.name}`
                : "নতুন খরচ যোগ করুন"}
          </DialogTitle>
          <DialogDescription>
            {context?.isCashier
              ? `ক্যাশিয়ার শুধুমাত্র ক্যাশ থেকে সর্বোচ্চ ${formatBDT(context.cashierLimit)} পর্যন্ত ছোট খরচ এন্ট্রি করতে পারবেন।`
              : "খরচ সংরক্ষণ করলে নির্বাচিত অ্যাকাউন্ট থেকে টাকা স্বয়ংক্রিয়ভাবে বিয়োগ হবে।"}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
            <Loader2 className="mr-2 size-4 animate-spin" />
            লোড হচ্ছে...
          </div>
        ) : loadError || !context ? (
          <p className="py-4 text-sm text-destructive">
            {loadError ?? "তথ্য লোড করা যায়নি"}
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="exp-date">তারিখ *</Label>
                <Input
                  id="exp-date"
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  disabled={isPending || isEditing}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="exp-amount">টাকার পরিমাণ (৳) *</Label>
                <Input
                  id="exp-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  max={context.isCashier ? context.cashierLimit : undefined}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums"
                  placeholder="0.00"
                  required
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>খরচের খাত *</Label>
              <Select
                value={categoryId}
                onValueChange={(v) => {
                  if (v) setCategoryId(v);
                }}
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <span className="truncate">
                    {selectedCategory
                      ? selectedCategory.name
                      : "খরচের খাত নির্বাচন করুন"}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {context.categories.map((cat) => (
                    <SelectItem key={cat.id} value={cat.id}>
                      {cat.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label>অ্যাকাউন্ট *</Label>
              <Select
                value={accountId}
                onValueChange={(v) => {
                  if (v) setAccountId(v);
                }}
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <span className="truncate">
                    {selectedAccount
                      ? selectedAccount.balance !== null
                        ? `${selectedAccount.name} (${formatBDT(selectedAccount.balance)})`
                        : selectedAccount.name
                      : "অ্যাকাউন্ট নির্বাচন করুন"}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {context.accounts.map((acc) => (
                    <SelectItem key={acc.id} value={acc.id}>
                      {acc.balance !== null
                        ? `${acc.name} (${formatBDT(acc.balance)})`
                        : acc.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {willGoNegative && (
              <div className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-50/70 p-2.5 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  সতর্কতা: এই খরচের পর &ldquo;{selectedAccount?.name}&rdquo;
                  অ্যাকাউন্টের ব্যালেন্স নেগেটিভ হয়ে যাবে (তবুও সংরক্ষণ করা যাবে)।
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="exp-note">নোট / বিবরণ (ঐচ্ছিক)</Label>
              <Textarea
                id="exp-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="যেমন: দোকানের চা-নাস্তা, রিকশা ভাড়া"
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                {isEditing ? "আপডেট করুন" : "সংরক্ষণ করুন"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
