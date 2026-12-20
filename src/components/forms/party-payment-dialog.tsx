"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Banknote, CheckCircle2, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import {
  getPaymentFormContextAction,
  paySupplierAction,
  receiveCustomerPaymentAction,
} from "@/actions/payments";
import { PaymentReceipt } from "@/components/print/payment-receipt";
import type { MemoPrintMode } from "@/components/print/sale-memo";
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
import type { PartyType } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, formatBDTBn, round2, toDec } from "@/lib/money";
import type {
  PaymentFormContextData,
  PaymentReceiptData,
} from "@/lib/services/payments";
import type { ShopInfo } from "@/lib/services/setting";

function getTodayYmdLocal(): string {
  const now = new Date();
  const dhaka = new Date(now.getTime() + 6 * 60 * 60 * 1000);
  return dhaka.toISOString().slice(0, 10);
}

interface PartyPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  partyType: PartyType;
  partyId: string | null;
  onSuccess?: (receipt: PaymentReceiptData) => void;
}

export function PartyPaymentDialog({
  open,
  onOpenChange,
  partyType,
  partyId,
  onSuccess,
}: PartyPaymentDialogProps) {
  const router = useRouter();
  const isCustomer = partyType === "CUSTOMER";

  const [loadingContext, setLoadingContext] = useState(false);
  const [context, setContext] = useState<PaymentFormContextData | null>(null);
  const [shop, setShop] = useState<ShopInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [amount, setAmount] = useState("");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(getTodayYmdLocal);
  const [invoiceId, setInvoiceId] = useState("__FIFO__");
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();

  const [completedReceipt, setCompletedReceipt] =
    useState<PaymentReceiptData | null>(null);
  const [printMode, setPrintMode] = useState<MemoPrintMode>("thermal");

  useEffect(() => {
    if (!open || !partyId) return;
    let active = true;

    const load = async () => {
      setLoadingContext(true);
      setLoadError(null);
      setCompletedReceipt(null);
      setInvoiceId("__FIFO__");
      setNote("");
      setDate(getTodayYmdLocal());

      const res = await getPaymentFormContextAction(partyType, partyId);
      if (!active) return;
      setLoadingContext(false);

      if (res.error || !res.context) {
        setLoadError(res.error ?? "তথ্য লোড করা যায়নি");
        setContext(null);
        return;
      }

      setContext(res.context);
      setShop(res.shop ?? null);
      setAmount(
        toDec(res.context.currentBalance).gt(0)
          ? res.context.currentBalance
          : "",
      );
      const cashAcc =
        res.context.accounts.find((a) => a.type === "CASH") ??
        res.context.accounts[0];
      setAccountId(cashAcc?.id ?? "");
    };

    void load();
    return () => {
      active = false;
    };
  }, [open, partyId, partyType]);

  const handleInvoiceSelect = (val: string | null) => {
    const next = val || "__FIFO__";
    setInvoiceId(next);
    if (next !== "__FIFO__" && context) {
      const inv = context.dueInvoices.find((i) => i.id === next);
      if (inv) {
        const capped =
          toDec(inv.due).gt(toDec(context.currentBalance))
            ? context.currentBalance
            : inv.due;
        setAmount(capped);
      }
    }
  };

  const triggerPrint = (mode: MemoPrintMode) => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!context) return;

    const amtTrim = amount.trim();
    if (!amtTrim || Number.isNaN(Number(amtTrim)) || Number(amtTrim) <= 0) {
      toast.error("সঠিক টাকার পরিমাণ লিখুন");
      return;
    }

    const amtDec = round2(amtTrim);
    if (amtDec.gt(round2(context.currentBalance))) {
      toast.error(
        `বর্তমান বাকি (${formatBDT(context.currentBalance)}) এর চেয়ে বেশি টাকা দেওয়া যাবে না`,
      );
      return;
    }

    if (!accountId) {
      toast.error("অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }

    startTransition(async () => {
      const res = isCustomer
        ? await receiveCustomerPaymentAction({
            customerId: context.partyId,
            accountId,
            amount: amtDec.toFixed(2),
            date,
            saleId: invoiceId !== "__FIFO__" ? invoiceId : undefined,
            note: note.trim() || undefined,
          })
        : await paySupplierAction({
            supplierId: context.partyId,
            accountId,
            amount: amtDec.toFixed(2),
            date,
            purchaseId: invoiceId !== "__FIFO__" ? invoiceId : undefined,
            note: note.trim() || undefined,
          });

      if (res.error || !res.receipt) {
        toast.error(res.error ?? "পেমেন্ট সংরক্ষণ করা যায়নি");
        return;
      }

      toast.success(
        isCustomer
          ? "বাকি আদায় সফলভাবে সংরক্ষিত হয়েছে"
          : "সাপ্লায়ার পরিশোধ সফলভাবে সংরক্ষিত হয়েছে",
      );
      setCompletedReceipt(res.receipt);
      if (res.shop) setShop(res.shop);
      onSuccess?.(res.receipt);
      router.refresh();
    });
  };

  const selectedAccount = context?.accounts.find((a) => a.id === accountId);
  const selectedInvoice =
    invoiceId !== "__FIFO__"
      ? context?.dueInvoices.find((i) => i.id === invoiceId)
      : null;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-md print:hidden">
          {completedReceipt ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-5" />
                  {isCustomer
                    ? "বাকি আদায় সম্পন্ন হয়েছে"
                    : "পরিশোধ সম্পন্ন হয়েছে"}
                </DialogTitle>
                <DialogDescription>
                  {completedReceipt.partyName} —{" "}
                  {formatBDTBn(completedReceipt.amount)} (
                  {completedReceipt.accountName})
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">পূর্বের বাকি</span>
                  <span className="tabular-nums">
                    {formatBDT(completedReceipt.previousDue)}
                  </span>
                </div>
                <div className="flex justify-between font-bold">
                  <span>{isCustomer ? "আদায়" : "পরিশোধ"}</span>
                  <span className="tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatBDT(completedReceipt.amount)}
                  </span>
                </div>
                <div className="flex justify-between border-t pt-1 font-semibold">
                  <span>অবশিষ্ট বাকি</span>
                  <span className="tabular-nums">
                    {formatBDT(completedReceipt.remainingDue)}
                  </span>
                </div>
              </div>

              <DialogFooter className="flex-col gap-2 sm:flex-col">
                <div className="grid w-full grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => triggerPrint("thermal")}
                  >
                    <Printer className="mr-1.5 size-4" />
                    রসিদ (৮০মিমি)
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => triggerPrint("a4")}
                  >
                    <Printer className="mr-1.5 size-4" />
                    A4 প্রিন্ট
                  </Button>
                </div>
                <Button
                  type="button"
                  className="w-full"
                  onClick={() => onOpenChange(false)}
                >
                  সম্পন্ন
                </Button>
              </DialogFooter>
            </>
          ) : (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Banknote className="size-5" />
                  {isCustomer ? "বাকি আদায়" : "সাপ্লায়ার পরিশোধ"}
                </DialogTitle>
                <DialogDescription>
                  {context
                    ? `${context.partyName} • বর্তমান বাকি: ${formatBDT(context.currentBalance)}`
                    : "তথ্য লোড হচ্ছে..."}
                </DialogDescription>
              </DialogHeader>

              {loadingContext ? (
                <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  লোড হচ্ছে...
                </div>
              ) : loadError || !context ? (
                <p className="py-4 text-sm text-destructive">
                  {loadError ?? "তথ্য পাওয়া যায়নি"}
                </p>
              ) : toDec(context.currentBalance).lte(0) ? (
                <p className="py-4 text-sm text-muted-foreground">
                  বর্তমানে কোনো বাকি নেই।
                </p>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-amount">টাকার পরিমাণ (৳) *</Label>
                      <Input
                        id="pay-amount"
                        type="number"
                        inputMode="decimal"
                        step="0.01"
                        min="0.01"
                        max={context.currentBalance}
                        value={amount}
                        onChange={(e) => setAmount(e.target.value)}
                        className="tabular-nums"
                        required
                        disabled={isPending}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="pay-date">তারিখ *</Label>
                      <Input
                        id="pay-date"
                        type="date"
                        value={date}
                        onChange={(e) => setDate(e.target.value)}
                        required
                        disabled={isPending}
                      />
                    </div>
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
                        <span>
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

                  {context.dueInvoices.length > 0 && (
                    <div className="space-y-1.5">
                      <Label>মেমো/ইনভয়েস সমন্বয় (ঐচ্ছিক)</Label>
                      <Select
                        value={invoiceId}
                        onValueChange={handleInvoiceSelect}
                        disabled={isPending}
                      >
                        <SelectTrigger className="w-full">
                          <span className="truncate">
                            {selectedInvoice
                              ? `${selectedInvoice.invoiceNo} (বাকি: ${formatBDT(selectedInvoice.due)})`
                              : "স্বয়ংক্রিয় (পুরাতন বাকি আগে — FIFO)"}
                          </span>
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__FIFO__">
                            স্বয়ংক্রিয় (পুরাতন বাকি আগে — FIFO)
                          </SelectItem>
                          {context.dueInvoices.map((inv) => (
                            <SelectItem key={inv.id} value={inv.id}>
                              {inv.invoiceNo} • {formatDateBn(inv.date)} • বাকি:{" "}
                              {formatBDT(inv.due)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="pay-note">নোট (ঐচ্ছিক)</Label>
                    <Textarea
                      id="pay-note"
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="মন্তব্য লিখুন"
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
                      {isPending && (
                        <Loader2 className="mr-1.5 size-4 animate-spin" />
                      )}
                      {isCustomer ? "আদায় সংরক্ষণ" : "পরিশোধ সংরক্ষণ"}
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Printable Receipt */}
      {completedReceipt && shop && (
        <PaymentReceipt
          receipt={completedReceipt}
          shop={shop}
          mode={printMode}
          printOnly
        />
      )}
    </>
  );
}
