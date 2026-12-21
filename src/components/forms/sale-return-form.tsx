"use client";

import { useMemo, useState, useTransition } from "react";
import Decimal from "decimal.js";
import { ArrowLeft, CheckCircle2, Loader2, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { createSaleReturnAction } from "@/actions/returns";
import type { MemoPrintMode } from "@/components/print/sale-memo";
import { SaleReturnSlip } from "@/components/print/sale-return-slip";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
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
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { formatDateBn } from "@/lib/dates";
import {
  add,
  div,
  formatBDT,
  formatBDTBn,
  mul,
  round2,
  toBanglaDigits,
  toDec,
} from "@/lib/money";
import { scoreProductMatch } from "@/lib/search-utils";
import type {
  SaleReturnFormData,
  SaleReturnFormLine,
  SaleReturnSlipData,
} from "@/lib/services/returns";
import type { ShopInfo } from "@/lib/services/setting";

interface LineDraft {
  qty: string;
  amount: string;
}

function calcMaxRefund(line: SaleReturnFormLine, qtyStr: string): Decimal {
  const trimmed = qtyStr.trim();
  if (!trimmed || Number.isNaN(Number(trimmed))) return new Decimal(0);
  const qty = toDec(trimmed);
  if (qty.lte(0)) return new Decimal(0);

  const sold = toDec(line.soldQty);
  const netTotal = round2(line.netLineTotal);
  const remaining = round2(line.remainingNetAmount);

  const proportional = qty.gte(sold)
    ? netTotal
    : round2(mul(qty, div(netTotal, sold)));
  return Decimal.min(proportional, remaining);
}

interface SaleReturnFormProps {
  data: SaleReturnFormData;
  shop: ShopInfo;
}

export function SaleReturnForm({ data, shop }: SaleReturnFormProps) {
  const defaultCashAcc =
    data.accounts.find((a) => a.type === "CASH")?.id ??
    data.accounts[0]?.id ??
    "";

  const [drafts, setDrafts] = useState<Record<string, LineDraft>>(() => {
    const initial: Record<string, LineDraft> = {};
    for (const line of data.lines) {
      initial[line.saleItemId] = { qty: "", amount: "0.00" };
    }
    return initial;
  });

  const canReduceDue =
    !data.customerIsWalkIn && toDec(data.customerBalance).gt(0);

  const [refundMethod, setRefundMethod] = useState<"CASH_REFUND" | "REDUCE_DUE">(
    "CASH_REFUND",
  );
  const [accountId, setAccountId] = useState<string>(defaultCashAcc);
  const [note, setNote] = useState("");
  const [lineQuery, setLineQuery] = useState("");
  const [isPending, startTransition] = useTransition();

  const visibleLines = useMemo(() => {
    const q = lineQuery.trim();
    if (!q) return data.lines;
    return data.lines.filter(
      (line) =>
        scoreProductMatch(
          {
            id: line.saleItemId,
            sku: "",
            name: line.productName,
            nameBn: line.productNameBn,
          },
          q,
        ) > 0,
    );
  }, [data.lines, lineQuery]);

  const [completedSlip, setCompletedSlip] = useState<SaleReturnSlipData | null>(
    null,
  );
  const [printMode, setPrintMode] = useState<MemoPrintMode>("thermal");

  const handleQtyChange = (line: SaleReturnFormLine, rawQty: string) => {
    const maxAmt = calcMaxRefund(line, rawQty);
    setDrafts((prev) => ({
      ...prev,
      [line.saleItemId]: {
        qty: rawQty,
        amount: maxAmt.gt(0) ? maxAmt.toFixed(2) : "0.00",
      },
    }));
  };

  const handleAmountChange = (saleItemId: string, rawAmount: string) => {
    setDrafts((prev) => ({
      ...prev,
      [saleItemId]: {
        ...(prev[saleItemId] ?? { qty: "", amount: "0.00" }),
        amount: rawAmount,
      },
    }));
  };

  // Compute live total refund
  let totalRefund = new Decimal(0);
  let activeCount = 0;
  for (const line of data.lines) {
    const d = drafts[line.saleItemId];
    if (!d) continue;
    const q = d.qty.trim();
    if (q !== "" && !Number.isNaN(Number(q)) && Number(q) > 0) {
      activeCount += 1;
      const a = d.amount.trim();
      if (a !== "" && !Number.isNaN(Number(a)) && Number(a) >= 0) {
        totalRefund = add(totalRefund, round2(a));
      }
    }
  }
  totalRefund = round2(totalRefund);

  const triggerPrint = (mode: MemoPrintMode) => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const itemsToReturn: Array<{
      saleItemId: string;
      qty: string;
      amount: string;
    }> = [];

    for (const line of data.lines) {
      const d = drafts[line.saleItemId];
      if (!d) continue;
      const qtyStr = d.qty.trim();
      if (qtyStr === "" || Number(qtyStr) === 0) continue;

      if (Number.isNaN(Number(qtyStr)) || Number(qtyStr) < 0) {
        toast.error(
          `"${line.productNameBn || line.productName}" এর ফেরত পরিমাণ সঠিক নয়`,
        );
        return;
      }

      const qtyDec = toDec(qtyStr);
      if (!line.allowFraction && !qtyDec.isInteger()) {
        toast.error(
          `"${line.productNameBn || line.productName}" (${line.unitNameBn}) এর জন্য দশমিক পরিমাণ দেওয়া যাবে না`,
        );
        return;
      }

      const returnable = toDec(line.returnableQty);
      if (qtyDec.gt(returnable)) {
        toast.error(
          `"${line.productNameBn || line.productName}" সর্বোচ্চ ${line.returnableQty} ${line.unitNameBn} ফেরত নেওয়া যাবে`,
        );
        return;
      }

      const maxAmt = calcMaxRefund(line, qtyStr);
      const amtStr = d.amount.trim() || "0";
      if (Number.isNaN(Number(amtStr)) || Number(amtStr) < 0) {
        toast.error("ফেরতের টাকার পরিমাণ সঠিক নয়");
        return;
      }
      const amtDec = round2(amtStr);
      if (amtDec.gt(maxAmt)) {
        toast.error(
          `"${line.productNameBn || line.productName}" এর ফেরতের টাকা সর্বোচ্চ ${formatBDTBn(maxAmt)} হতে পারবে`,
        );
        return;
      }

      itemsToReturn.push({
        saleItemId: line.saleItemId,
        qty: qtyStr,
        amount: amtDec.toFixed(2),
      });
    }

    if (itemsToReturn.length === 0) {
      toast.error("কমপক্ষে একটি প্রোডাক্টের ফেরত পরিমাণ লিখুন");
      return;
    }

    if (refundMethod === "CASH_REFUND" && !accountId) {
      toast.error("নগদ ফেরতের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }

    if (refundMethod === "REDUCE_DUE") {
      if (data.customerIsWalkIn) {
        toast.error("সাধারণ ক্রেতার জন্য 'বাকি থেকে বাদ' করা যাবে না");
        return;
      }
      if (totalRefund.gt(toDec(data.customerBalance))) {
        toast.error(
          `কাস্টমারের বর্তমান বাকি (${formatBDTBn(data.customerBalance)}) এর চেয়ে বেশি বাদ দেওয়া যাবে না`,
        );
        return;
      }
    }

    startTransition(async () => {
      const result = await createSaleReturnAction({
        saleId: data.saleId,
        refundMethod,
        accountId: refundMethod === "CASH_REFUND" ? accountId : undefined,
        note: note.trim() || undefined,
        items: itemsToReturn,
      });

      if (result.error || !result.returnSlip) {
        toast.error(result.error ?? "বিক্রয় ফেরত সংরক্ষণ করা যায়নি");
        return;
      }

      toast.success("বিক্রয় ফেরত সফলভাবে সম্পন্ন হয়েছে");
      setCompletedSlip(result.returnSlip);
    });
  };

  if (completedSlip) {
    return (
      <div className="space-y-6 print:space-y-0">
        <Card className="border-emerald-300 bg-emerald-50/40 dark:bg-emerald-950/20 print:hidden">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
              বিক্রয় ফেরত সফলভাবে সংরক্ষিত হয়েছে
            </CardTitle>
            <CardDescription>
              মূল মেমো: {completedSlip.saleInvoiceNo} • মোট ফেরত:{" "}
              {formatBDTBn(completedSlip.total)}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => triggerPrint("thermal")}
            >
              <Printer className="mr-1.5 size-4" />
              স্লিপ প্রিন্ট (৮০মিমি)
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => triggerPrint("a4")}
            >
              <Printer className="mr-1.5 size-4" />
              A4 প্রিন্ট
            </Button>
            <LinkButton
              variant="secondary"
              href={`/sales/${completedSlip.saleId}`}
            >
              বিক্রয় বিস্তারিত দেখুন
            </LinkButton>
          </CardContent>
        </Card>

        <div className="flex items-center justify-center gap-2 print:hidden">
          <Button
            type="button"
            size="sm"
            variant={printMode === "thermal" ? "default" : "outline"}
            onClick={() => setPrintMode("thermal")}
          >
            ৮০মিমি স্লিপ প্রিভিউ
          </Button>
          <Button
            type="button"
            size="sm"
            variant={printMode === "a4" ? "default" : "outline"}
            onClick={() => setPrintMode("a4")}
          >
            A4 স্লিপ প্রিভিউ
          </Button>
        </div>

        <SaleReturnSlip
          returnSlip={completedSlip}
          shop={shop}
          mode={printMode}
        />
      </div>
    );
  }

  const selectedAccount = data.accounts.find((a) => a.id === accountId);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={`/sales/${data.saleId}`}
            aria-label="বিক্রয় বিস্তারিতে ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">বিক্রয় ফেরত</h1>
            <p className="text-sm text-muted-foreground">
              মেমো <span className="tabular-nums font-medium">{data.invoiceNo}</span>{" "}
              • {formatDateBn(data.date, { withTime: true })} • {data.customerName}
            </p>
          </div>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">বিক্রিত পণ্যের তালিকা</CardTitle>
          <CardDescription>
            যে পণ্যগুলো ফেরত এসেছে সেগুলোর পরিমাণ লিখুন। ফেরতের টাকা স্বয়ংক্রিয়ভাবে
            হিসাব হবে (প্রয়োজনে কমানো যাবে, বাড়ানো যাবে না)।
          </CardDescription>
          {data.lines.length > 1 && (
            <SearchInput
              value={lineQuery}
              onValueChange={setLineQuery}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  setLineQuery("");
                }
              }}
              placeholder="পণ্য খুঁজুন…"
              containerClassName="mt-2 max-w-sm"
            />
          )}
        </CardHeader>
        <CardContent>
          {visibleLines.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              কোনো ফলাফল নেই — “{lineQuery.trim()}”
            </p>
          ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>প্রোডাক্ট</TableHead>
                  <TableHead className="text-right">বিক্রি</TableHead>
                  <TableHead className="text-right">আগে ফেরত</TableHead>
                  <TableHead className="text-right">ফেরতযোগ্য</TableHead>
                  <TableHead className="w-36 text-right">ফেরত পরিমাণ</TableHead>
                  <TableHead className="w-40 text-right">ফেরত টাকা (৳)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLines.map((line) => {
                  const d = drafts[line.saleItemId] ?? { qty: "", amount: "0.00" };
                  const returnable = toDec(line.returnableQty);
                  const maxAmt = calcMaxRefund(line, d.qty);
                  const disabled = returnable.lte(0) || isPending;

                  return (
                    <TableRow key={line.saleItemId}>
                      <TableCell>
                        <div className="font-medium">
                          <HighlightedText
                            text={line.productNameBn || line.productName}
                            query={lineQuery}
                          />
                        </div>
                        <div className="text-xs text-muted-foreground">
                          ইউনিট: {line.unitNameBn}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm whitespace-nowrap">
                        {toBanglaDigits(line.soldQty)} {line.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm whitespace-nowrap text-muted-foreground">
                        {toBanglaDigits(line.alreadyReturnedQty)} {line.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm font-semibold whitespace-nowrap">
                        {toBanglaDigits(line.returnableQty)} {line.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step={line.allowFraction ? "0.001" : "1"}
                          min="0"
                          max={line.returnableQty}
                          value={d.qty}
                          onChange={(e) => handleQtyChange(line, e.target.value)}
                          placeholder="0"
                          disabled={disabled}
                          className="h-9 text-right tabular-nums"
                        />
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step="0.01"
                          min="0"
                          max={maxAmt.toFixed(2)}
                          value={d.amount}
                          onChange={(e) =>
                            handleAmountChange(line.saleItemId, e.target.value)
                          }
                          disabled={disabled || maxAmt.lte(0)}
                          className="h-9 text-right tabular-nums"
                        />
                        {maxAmt.gt(0) && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">
                            সর্বোচ্চ: {formatBDT(maxAmt)}
                          </p>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">ফেরত পরিশোধের মাধ্যম</CardTitle>
            <CardDescription>
              কাস্টমার: {data.customerName}
              {!data.customerIsWalkIn && (
                <> • বর্তমান বাকি: {formatBDT(data.customerBalance)}</>
              )}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={refundMethod === "CASH_REFUND" ? "default" : "outline"}
                onClick={() => setRefundMethod("CASH_REFUND")}
                disabled={isPending}
              >
                নগদ ফেরত
              </Button>
              <Button
                type="button"
                variant={refundMethod === "REDUCE_DUE" ? "default" : "outline"}
                onClick={() => setRefundMethod("REDUCE_DUE")}
                disabled={isPending || !canReduceDue}
                title={
                  data.customerIsWalkIn
                    ? "সাধারণ ক্রেতার জন্য প্রযোজ্য নয়"
                    : !canReduceDue
                      ? "কাস্টমারের কোনো বাকি নেই"
                      : undefined
                }
              >
                বাকি থেকে বাদ
              </Button>
            </div>

            {data.customerIsWalkIn && (
              <p className="text-xs text-muted-foreground">
                সাধারণ ক্রেতার (Walk-in) জন্য শুধুমাত্র নগদ ফেরত প্রযোজ্য।
              </p>
            )}

            {refundMethod === "CASH_REFUND" && (
              <div className="space-y-1.5">
                <Label>ফেরত দেওয়ার অ্যাকাউন্ট *</Label>
                <Select
                  value={accountId}
                  onValueChange={(val) => {
                    if (val) setAccountId(val);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full">
                    <span>
                      {selectedAccount
                        ? `${selectedAccount.name} (${formatBDT(selectedAccount.balance)})`
                        : "অ্যাকাউন্ট নির্বাচন করুন"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {data.accounts.map((acc) => (
                      <SelectItem key={acc.id} value={acc.id}>
                        {acc.name} ({formatBDT(acc.balance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="return-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="return-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ফেরতের কারণ বা মন্তব্য"
                rows={2}
                disabled={isPending}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">ফেরতের সারসংক্ষেপ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">নির্বাচিত আইটেম</span>
                <span className="font-medium">
                  {toBanglaDigits(String(activeCount))} টি
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">মাধ্যম</span>
                <span className="font-medium">
                  {refundMethod === "REDUCE_DUE"
                    ? "বাকি থেকে বাদ"
                    : `নগদ ফেরত (${selectedAccount?.name ?? "—"})`}
                </span>
              </div>
              <div className="flex justify-between border-t pt-2 text-lg font-bold">
                <span>মোট ফেরত</span>
                <span className="tabular-nums">{formatBDT(totalRefund)}</span>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="submit"
                className="flex-1"
                disabled={isPending || activeCount === 0}
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    সংরক্ষণ হচ্ছে...
                  </>
                ) : (
                  <>
                    <RotateCcw className="mr-2 size-4" />
                    ফেরত নিশ্চিত করুন
                  </>
                )}
              </Button>
              <LinkButton variant="outline" href={`/sales/${data.saleId}`}>
                বাতিল
              </LinkButton>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
