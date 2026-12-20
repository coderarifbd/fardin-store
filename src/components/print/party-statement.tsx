"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Banknote, Calendar, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { cancelPaymentAction } from "@/actions/payments";
import { PartyPaymentDialog } from "@/components/forms/party-payment-dialog";
import { PaymentReceipt } from "@/components/print/payment-receipt";
import { PrintDocument } from "@/components/print/print-document";
import type { MemoPrintMode } from "@/components/print/sale-memo";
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
import { Textarea } from "@/components/ui/textarea";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import type { PartyDetailData } from "@/lib/services/party";
import type { PaymentReceiptData } from "@/lib/services/payments";
import type { ShopInfo } from "@/lib/services/setting";

interface PartyStatementProps {
  partyType: "SUPPLIER" | "CUSTOMER";
  party: PartyDetailData;
  shop: ShopInfo;
  fromYmd: string;
  toYmd: string;
  recentPayments?: PaymentReceiptData[];
  canCancelPayments?: boolean;
}

export function PartyStatement({
  partyType,
  party,
  shop,
  fromYmd,
  toYmd,
  recentPayments = [],
  canCancelPayments = false,
}: PartyStatementProps) {
  const router = useRouter();
  const [from, setFrom] = useState(fromYmd);
  const [to, setTo] = useState(toYmd);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const [activeReceiptPrint, setActiveReceiptPrint] = useState<{
    receipt: PaymentReceiptData;
    mode: MemoPrintMode;
  } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<PaymentReceiptData | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const handleAfterPrint = () => {
      setActiveReceiptPrint(null);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const triggerReceiptPrint = (
    receipt: PaymentReceiptData,
    mode: MemoPrintMode,
  ) => {
    setActiveReceiptPrint({ receipt, mode });
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const res = await cancelPaymentAction({
        transactionId: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("পেমেন্ট বাতিল করা হয়েছে এবং হিসাব সমন্বয় হয়েছে");
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    });
  };

  const isSupplier = partyType === "SUPPLIER";
  const basePath = isSupplier ? "/suppliers" : "/customers";
  const partyLabel = isSupplier ? "সাপ্লায়ার" : "কাস্টমার";
  const invoiceLabel = isSupplier ? "মোট ক্রয়" : "মোট বিক্রয়";
  const paidLabel = isSupplier ? "মোট পরিশোধ" : "মোট আদায়";
  const paymentBtnLabel = isSupplier ? "পরিশোধ" : "বাকি আদায়";
  const debitColLabel = isSupplier ? "ডেবিট (ক্রয়)" : "ডেবিট (বিক্রয়)";
  const creditColLabel = isSupplier ? "ক্রেডিট (পরিশোধ)" : "ক্রেডিট (আদায়)";

  const currentBalance = toDec(party.balance);
  const closingBalance = toDec(party.ledger.closingBalance);

  const handleDateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    router.push(`${basePath}/${party.id}?${qs.toString()}`);
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Screen Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={basePath}
            aria-label="তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {party.name}
              </h1>
              <Badge variant={party.isActive ? "secondary" : "outline"}>
                {party.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {party.phone ? `ফোন: ${party.phone}` : "ফোন নম্বর নেই"}
              {party.address ? ` • ${party.address}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            disabled={!party.isActive || currentBalance.lte(0)}
            onClick={() => setPaymentOpen(true)}
            title={
              currentBalance.lte(0)
                ? "কোনো বাকি নেই"
                : !party.isActive
                  ? "নিষ্ক্রিয়"
                  : undefined
            }
          >
            <Banknote className="mr-1.5 size-4" />
            {paymentBtnLabel}
          </Button>

          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setActiveReceiptPrint(null);
              window.setTimeout(() => window.print(), 50);
            }}
          >
            <Printer className="mr-1.5 size-4" />
            প্রিন্ট (A4)
          </Button>
        </div>
      </div>

      {/* Summary Cards (screen only) */}
      <div className="grid gap-4 sm:grid-cols-3 print:hidden">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{invoiceLabel}</CardDescription>
            <CardTitle className="text-xl">
              {formatBDT(party.totalInvoiceAmount)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{paidLabel}</CardDescription>
            <CardTitle className="text-xl">
              {formatBDT(party.totalPaidAmount)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>বর্তমান বাকি</CardDescription>
            <CardTitle
              className={
                currentBalance.gt(0)
                  ? "text-xl text-destructive"
                  : "text-xl"
              }
            >
              {formatBDT(currentBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Date Range Filter (screen only) */}
      <form
        onSubmit={handleDateSubmit}
        className="mx-auto flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden"
      >
        <p className="text-sm font-medium text-muted-foreground">
          লেজার সময়কাল: {formatDateBn(fromYmd)} – {formatDateBn(toYmd)}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="size-4 text-muted-foreground" />
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-36 bg-background"
            aria-label="শুরুর তারিখ"
          />
          <span className="text-xs text-muted-foreground">থেকে</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-36 bg-background"
            aria-label="শেষ তারিখ"
          />
          <Button type="submit" size="sm" variant="secondary">
            দেখুন
          </Button>
        </div>
      </form>

      {/* White Paper A4 Statement */}
      <div
        className={
          activeReceiptPrint || paymentOpen ? "print:hidden" : undefined
        }
      >
        <PrintDocument size="a4">
        <div className="text-sm text-black">
          <div className="border-b-2 border-black pb-3 text-center">
            <h2 className="text-2xl font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-sm">{shop.address}</p>}
            {shop.phone && (
              <p className="text-sm">ফোন: {toBanglaDigits(shop.phone)}</p>
            )}
            <p className="mt-2 text-base font-semibold underline underline-offset-4">
              {partyLabel} হিসাব বিবরণী (Statement)
            </p>
          </div>

          <div className="my-4 flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-start">
            <div className="space-y-0.5">
              <p className="font-semibold">
                {partyLabel}: {party.name}
              </p>
              {party.phone && (
                <p>ফোন: {toBanglaDigits(party.phone)}</p>
              )}
              {party.address && <p>ঠিকানা: {party.address}</p>}
            </div>
            <div className="space-y-0.5 sm:text-right">
              <p>
                সময়কাল: {formatDateBn(fromYmd)} – {formatDateBn(toYmd)}
              </p>
              <p className="font-semibold">
                বর্তমান বাকি: {formatBDTBn(currentBalance)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-black text-sm">
              <thead>
                <tr className="border-b-2 border-black">
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    তারিখ
                  </th>
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    বিবরণ
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    {debitColLabel}
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    {creditColLabel}
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    চলমান ব্যালেন্স
                  </th>
                </tr>
              </thead>
              <tbody>
                {party.ledger.rows.map((row) => {
                  const debitDec = toDec(row.debit);
                  const creditDec = toDec(row.credit);
                  const runDec = toDec(row.runningBalance);
                  return (
                    <tr
                      key={row.id}
                      className={row.isOpening ? "font-semibold" : ""}
                    >
                      <td className="border border-black px-2 py-1.5 whitespace-nowrap">
                        {formatDateBn(row.date)}
                      </td>
                      <td className="border border-black px-2 py-1.5">
                        {row.description}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                        {row.isOpening || debitDec.isZero()
                          ? "—"
                          : formatBDTBn(debitDec)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                        {row.isOpening || creditDec.isZero()
                          ? "—"
                          : formatBDTBn(creditDec)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                        {formatBDTBn(runDec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black font-bold">
                  <td
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-left"
                  >
                    সময়কালের মোট / সমাপনী ব্যালেন্স
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(party.ledger.totalDebit)}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(party.ledger.totalCredit)}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(closingBalance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {shop.memoFooter && (
            <p className="mt-8 border-t border-black pt-2 text-center text-xs">
              {shop.memoFooter}
            </p>
          )}
        </div>
      </PrintDocument>
      </div>

      {/* Active Receipt Print */}
      {activeReceiptPrint && (
        <PaymentReceipt
          receipt={activeReceiptPrint.receipt}
          shop={shop}
          mode={activeReceiptPrint.mode}
          printOnly
        />
      )}

      {/* Recent Payments History (screen only) */}
      {recentPayments.length > 0 && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">
              {isSupplier ? "সাম্প্রতিক পরিশোধ" : "সাম্প্রতিক বাকি আদায়"}
            </CardTitle>
            <CardDescription>
              সর্বশেষ {toBanglaDigits(String(recentPayments.length))} টি পেমেন্ট
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {recentPayments.map((pay) => (
              <div
                key={pay.id}
                className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="tabular-nums text-sm font-semibold">
                      {formatBDT(pay.amount)}
                    </span>
                    <Badge variant="outline">{pay.accountName}</Badge>
                    {pay.status === "CANCELLED" && (
                      <Badge variant="destructive">বাতিল</Badge>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {formatDateBn(pay.date)} • {pay.createdByName}
                    {pay.note ? ` • ${pay.note}` : ""}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => triggerReceiptPrint(pay, "thermal")}
                  >
                    <Printer className="mr-1 size-3.5" />
                    ৮০মিমি
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => triggerReceiptPrint(pay, "a4")}
                  >
                    <Printer className="mr-1 size-3.5" />
                    A4
                  </Button>
                  {canCancelPayments && pay.status === "POSTED" && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setCancelTarget(pay);
                        setCancelReason("");
                      }}
                    >
                      <Ban className="mr-1 size-3.5 text-destructive" />
                      বাতিল
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Payment Dialog */}
      <PartyPaymentDialog
        open={paymentOpen}
        onOpenChange={setPaymentOpen}
        partyType={partyType}
        partyId={party.id}
      />

      {/* Cancel Payment Dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md print:hidden">
          <DialogHeader>
            <DialogTitle>পেমেন্ট বাতিল করুন</DialogTitle>
            <DialogDescription>
              {cancelTarget
                ? `${formatBDT(cancelTarget.amount)} (${cancelTarget.accountName}) বাতিল করলে ব্যালেন্স ও মেমোর বাকি পুনরুদ্ধার হবে।`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="party-cancel-reason">বাতিলের কারণ *</Label>
              <Textarea
                id="party-cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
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
