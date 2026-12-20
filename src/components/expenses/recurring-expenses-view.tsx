"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  CalendarClock,
  Loader2,
  Pencil,
  Plus,
  Power,
} from "lucide-react";
import { toast } from "sonner";
import {
  createRecurringExpenseAction,
  toggleRecurringExpenseActiveAction,
  updateRecurringExpenseAction,
} from "@/actions/expenses";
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
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatBDT, toBanglaDigits } from "@/lib/money";
import type { RecurringExpenseItem } from "@/lib/services/expenses";

interface RecurringExpensesViewProps {
  items: RecurringExpenseItem[];
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{ id: string; name: string }>;
}

export function RecurringExpensesView({
  items,
  categories,
  accounts,
}: RecurringExpensesViewProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<RecurringExpenseItem | null>(null);

  const [name, setName] = useState("");
  const [categoryId, setCategoryId] = useState(categories[0]?.id ?? "");
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [dayOfMonth, setDayOfMonth] = useState("5");
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();

  const openAdd = () => {
    setEditing(null);
    setName("");
    setCategoryId(categories[0]?.id ?? "");
    setAccountId(accounts[0]?.id ?? "");
    setAmount("");
    setDayOfMonth("5");
    setNote("");
    setDialogOpen(true);
  };

  const openEdit = (item: RecurringExpenseItem) => {
    setEditing(item);
    setName(item.name);
    setCategoryId(item.categoryId);
    setAccountId(item.accountId);
    setAmount(item.amount);
    setDayOfMonth(String(item.dayOfMonth));
    setNote(item.note ?? "");
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        name,
        categoryId,
        accountId,
        amount,
        dayOfMonth: Number(dayOfMonth),
        note: note.trim() || undefined,
      };
      const res = editing
        ? await updateRecurringExpenseAction(editing.id, payload)
        : await createRecurringExpenseAction(payload);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        editing
          ? "নিয়মিত খরচ আপডেট হয়েছে"
          : "নতুন নিয়মিত খরচ যোগ করা হয়েছে",
      );
      setDialogOpen(false);
      router.refresh();
    });
  };

  const handleToggle = (item: RecurringExpenseItem) => {
    startTransition(async () => {
      const res = await toggleRecurringExpenseActiveAction(
        item.id,
        !item.isActive,
      );
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        !item.isActive ? "সক্রিয় করা হয়েছে" : "নিষ্ক্রিয় করা হয়েছে",
      );
      router.refresh();
    });
  };

  const selectedCatName =
    categories.find((c) => c.id === categoryId)?.name ?? "খাত নির্বাচন করুন";
  const selectedAccName =
    accounts.find((a) => a.id === accountId)?.name ?? "অ্যাকাউন্ট নির্বাচন করুন";

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/expenses"
            aria-label="খরচ তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              নিয়মিত মাসিক খরচ
            </h1>
            <p className="text-sm text-muted-foreground">
              প্রতি মাসের ভাড়া, বিল ইত্যাদি সেট করে রাখুন — খরচ পাতায় এক ক্লিকে
              পরিশোধ করা যাবে (স্বয়ংক্রিয়ভাবে কাটা হবে না)
            </p>
          </div>
        </div>

        <Button type="button" onClick={openAdd}>
          <Plus className="mr-1.5 size-4" />
          নতুন নিয়মিত খরচ
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarClock className="size-4" />
            মোট {toBanglaDigits(String(items.length))} টি নিয়মিত খরচ
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              এখনো কোনো নিয়মিত মাসিক খরচ যোগ করা হয়নি (যেমন: দোকান ভাড়া
              ৳১৫,০০০ — প্রতি মাসের ৫ তারিখ)
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>নাম</TableHead>
                    <TableHead>খাত</TableHead>
                    <TableHead>অ্যাকাউন্ট</TableHead>
                    <TableHead>মাসের তারিখ</TableHead>
                    <TableHead className="text-right">পরিমাণ</TableHead>
                    <TableHead>স্ট্যাটাস</TableHead>
                    <TableHead className="text-right">অ্যাকশন</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="font-medium">{item.name}</div>
                        {item.note && (
                          <p className="text-xs text-muted-foreground">
                            {item.note}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">{item.categoryName}</Badge>
                      </TableCell>
                      <TableCell className="text-sm">
                        {item.accountName}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">
                        প্রতি মাসের {toBanglaDigits(String(item.dayOfMonth))}{" "}
                        তারিখ
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-semibold whitespace-nowrap">
                        {formatBDT(item.amount)}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={item.isActive ? "secondary" : "outline"}
                        >
                          {item.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openEdit(item)}
                            disabled={isPending}
                          >
                            <Pencil className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleToggle(item)}
                            disabled={isPending}
                            title={
                              item.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"
                            }
                          >
                            <Power
                              className={
                                item.isActive
                                  ? "size-3.5 text-destructive"
                                  : "size-3.5 text-emerald-600"
                              }
                            />
                          </Button>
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

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "নিয়মিত খরচ সম্পাদনা" : "নতুন নিয়মিত মাসিক খরচ"}
            </DialogTitle>
            <DialogDescription>
              প্রতি মাসে এই খরচটি খরচ পাতায় বাকি হিসেবে দেখাবে
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="rec-name">খরচের নাম *</Label>
              <Input
                id="rec-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="যেমন: দোকান ভাড়া"
                required
                disabled={isPending}
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>খাত *</Label>
                <Select
                  value={categoryId}
                  onValueChange={(v) => {
                    if (v) setCategoryId(v);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full">
                    <span className="truncate">{selectedCatName}</span>
                  </SelectTrigger>
                  <SelectContent>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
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
                    <span className="truncate">{selectedAccName}</span>
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="rec-amount">পরিমাণ (৳) *</Label>
                <Input
                  id="rec-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rec-day">মাসের তারিখ (১–৩১) *</Label>
                <Input
                  id="rec-day"
                  type="number"
                  min="1"
                  max="31"
                  value={dayOfMonth}
                  onChange={(e) => setDayOfMonth(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="rec-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="rec-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                সংরক্ষণ করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
