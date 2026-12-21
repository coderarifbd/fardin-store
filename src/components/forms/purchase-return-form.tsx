"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import { ArrowLeft, Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { createPurchaseReturnAction } from "@/actions/returns";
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
  formatBDT,
  mul,
  round2,
  toBanglaDigits,
  toDec,
} from "@/lib/money";
import { scoreProductMatch } from "@/lib/search-utils";
import type {
  PurchaseReturnFormData,
  PurchaseReturnFormLine,
} from "@/lib/services/returns";

interface LineDraft {
  qty: string;
  amount: string;
}

function calcDefaultAmount(
  line: PurchaseReturnFormLine,
  qtyStr: string,
): Decimal {
  const trimmed = qtyStr.trim();
  if (!trimmed || Number.isNaN(Number(trimmed))) return new Decimal(0);
  const qty = toDec(trimmed);
  if (qty.lte(0)) return new Decimal(0);
  return round2(mul(mul(qty, line.costPerBase), line.factor));
}

interface PurchaseReturnFormProps {
  data: PurchaseReturnFormData;
}

export function PurchaseReturnForm({ data }: PurchaseReturnFormProps) {
  const router = useRouter();
  const defaultCashAcc =
    data.accounts.find((a) => a.type === "CASH")?.id ??
    data.accounts[0]?.id ??
    "";

  const [drafts, setDrafts] = useState<Record<string, LineDraft>>(() => {
    const initial: Record<string, LineDraft> = {};
    for (const line of data.lines) {
      initial[line.purchaseItemId] = { qty: "", amount: "0.00" };
    }
    return initial;
  });

  const [settlementMethod, setSettlementMethod] = useState<
    "REDUCE_DUE" | "CASH_REFUND"
  >("REDUCE_DUE");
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
            id: line.purchaseItemId,
            sku: "",
            name: line.productName,
            nameBn: line.productNameBn,
          },
          q,
        ) > 0,
    );
  }, [data.lines, lineQuery]);

  const handleQtyChange = (line: PurchaseReturnFormLine, rawQty: string) => {
    const autoAmt = calcDefaultAmount(line, rawQty);
    setDrafts((prev) => ({
      ...prev,
      [line.purchaseItemId]: {
        qty: rawQty,
        amount: autoAmt.gt(0) ? autoAmt.toFixed(2) : "0.00",
      },
    }));
  };

  const handleAmountChange = (purchaseItemId: string, rawAmount: string) => {
    setDrafts((prev) => ({
      ...prev,
      [purchaseItemId]: {
        ...(prev[purchaseItemId] ?? { qty: "", amount: "0.00" }),
        amount: rawAmount,
      },
    }));
  };

  let totalAmount = new Decimal(0);
  let activeCount = 0;
  for (const line of data.lines) {
    const d = drafts[line.purchaseItemId];
    if (!d) continue;
    const q = d.qty.trim();
    if (q !== "" && !Number.isNaN(Number(q)) && Number(q) > 0) {
      activeCount += 1;
      const a = d.amount.trim();
      if (a !== "" && !Number.isNaN(Number(a)) && Number(a) >= 0) {
        totalAmount = add(totalAmount, round2(a));
      }
    }
  }
  totalAmount = round2(totalAmount);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    const itemsToReturn: Array<{
      purchaseItemId: string;
      qty: string;
      amount: string;
    }> = [];

    for (const line of data.lines) {
      const d = drafts[line.purchaseItemId];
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

      if (qtyDec.gt(toDec(line.returnableQty))) {
        toast.error(
          `"${line.productNameBn || line.productName}" সর্বোচ্চ ${line.returnableQty} ${line.unitNameBn} ফেরত দেওয়া যাবে`,
        );
        return;
      }

      const qtyBase = mul(qtyDec, line.factor).toDecimalPlaces(
        3,
        Decimal.ROUND_HALF_UP,
      );
      if (qtyBase.gt(toDec(line.currentStockBase))) {
        toast.error(
          `"${line.productNameBn || line.productName}" এর পর্যাপ্ত স্টক নেই (বর্তমান স্টক: ${line.currentStockDisplay})`,
        );
        return;
      }

      const amtStr = d.amount.trim() || "0";
      if (Number.isNaN(Number(amtStr)) || Number(amtStr) < 0) {
        toast.error("ফেরতের টাকার পরিমাণ সঠিক নয়");
        return;
      }

      itemsToReturn.push({
        purchaseItemId: line.purchaseItemId,
        qty: qtyStr,
        amount: round2(amtStr).toFixed(2),
      });
    }

    if (itemsToReturn.length === 0) {
      toast.error("কমপক্ষে একটি প্রোডাক্টের ফেরত পরিমাণ লিখুন");
      return;
    }

    if (settlementMethod === "CASH_REFUND" && !accountId) {
      toast.error("নগদ ফেরত গ্রহণের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }

    startTransition(async () => {
      const result = await createPurchaseReturnAction({
        purchaseId: data.purchaseId,
        settlementMethod,
        accountId: settlementMethod === "CASH_REFUND" ? accountId : undefined,
        note: note.trim() || undefined,
        items: itemsToReturn,
      });

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success("সাপ্লায়ারকে ফেরত সফলভাবে সম্পন্ন হয়েছে");
      router.push(`/purchases/${data.purchaseId}`);
      router.refresh();
    });
  };

  const selectedAccount = data.accounts.find((a) => a.id === accountId);

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <div className="flex items-center gap-2">
        <LinkButton
          variant="ghost"
          size="icon"
          href={`/purchases/${data.purchaseId}`}
          aria-label="ক্রয় বিস্তারিতে ফিরুন"
        >
          <ArrowLeft className="size-4" />
        </LinkButton>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            সাপ্লায়ারকে ফেরত (ক্রয় ফেরত)
          </h1>
          <p className="text-sm text-muted-foreground">
            ইনভয়েস <span className="tabular-nums font-medium">{data.invoiceNo}</span>{" "}
            • {formatDateBn(data.date)} • {data.supplierName}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">ক্রয়কৃত পণ্যের তালিকা</CardTitle>
          <CardDescription>
            ফেরত পরিমাণ কখনোই ফেরতযোগ্য পরিমাণ বা বর্তমান স্টকের চেয়ে বেশি হতে
            পারবে না।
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
                  <TableHead className="text-right">ক্রয়</TableHead>
                  <TableHead className="text-right">আগে ফেরত</TableHead>
                  <TableHead className="text-right">বর্তমান স্টক</TableHead>
                  <TableHead className="w-36 text-right">ফেরত পরিমাণ</TableHead>
                  <TableHead className="w-40 text-right">ফেরত মূল্য (৳)</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleLines.map((line) => {
                  const d = drafts[line.purchaseItemId] ?? {
                    qty: "",
                    amount: "0.00",
                  };
                  const maxAllowed = toDec(line.maxReturnableByStock);
                  const disabled = maxAllowed.lte(0) || isPending;

                  return (
                    <TableRow key={line.purchaseItemId}>
                      <TableCell>
                        <div className="font-medium">
                          <HighlightedText
                            text={line.productNameBn || line.productName}
                            query={lineQuery}
                          />
                        </div>
                        <div className="text-xs text-muted-foreground">
                          কস্ট: {formatBDT(line.costPerBase)}/{line.baseUnitNameBn}{" "}
                          • ইউনিট: {line.unitNameBn}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm whitespace-nowrap">
                        {toBanglaDigits(line.purchasedQty)} {line.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm whitespace-nowrap text-muted-foreground">
                        {toBanglaDigits(line.alreadyReturnedQty)} {line.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right text-sm whitespace-nowrap">
                        <div>{line.currentStockDisplay}</div>
                        <div className="text-[11px] text-muted-foreground">
                          সর্বোচ্চ ফেরত: {toBanglaDigits(line.maxReturnableByStock)}{" "}
                          {line.unitNameBn}
                        </div>
                      </TableCell>
                      <TableCell className="text-right">
                        <Input
                          type="number"
                          inputMode="decimal"
                          step={line.allowFraction ? "0.001" : "1"}
                          min="0"
                          max={line.maxReturnableByStock}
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
                          value={d.amount}
                          onChange={(e) =>
                            handleAmountChange(
                              line.purchaseItemId,
                              e.target.value,
                            )
                          }
                          disabled={disabled}
                          className="h-9 text-right tabular-nums"
                        />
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
            <CardTitle className="text-base">সমন্বয়ের মাধ্যম</CardTitle>
            <CardDescription>
              সাপ্লায়ার: {data.supplierName} • বর্তমান প্রদেয়:{" "}
              {formatBDT(data.supplierBalance)}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={
                  settlementMethod === "REDUCE_DUE" ? "default" : "outline"
                }
                onClick={() => setSettlementMethod("REDUCE_DUE")}
                disabled={isPending}
              >
                বাকি থেকে বাদ
              </Button>
              <Button
                type="button"
                variant={
                  settlementMethod === "CASH_REFUND" ? "default" : "outline"
                }
                onClick={() => setSettlementMethod("CASH_REFUND")}
                disabled={isPending}
              >
                নগদ ফেরত পেয়েছি
              </Button>
            </div>

            {settlementMethod === "CASH_REFUND" && (
              <div className="space-y-1.5">
                <Label>জমা হওয়ার অ্যাকাউন্ট *</Label>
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
              <Label htmlFor="purchase-return-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="purchase-return-note"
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
                  {settlementMethod === "REDUCE_DUE"
                    ? "বাকি থেকে বাদ"
                    : `নগদ ফেরত পেয়েছি (${selectedAccount?.name ?? "—"})`}
                </span>
              </div>
              <div className="flex justify-between border-t pt-2 text-lg font-bold">
                <span>মোট ফেরত মূল্য</span>
                <span className="tabular-nums">{formatBDT(totalAmount)}</span>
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
              <LinkButton
                variant="outline"
                href={`/purchases/${data.purchaseId}`}
              >
                বাতিল
              </LinkButton>
            </div>
          </CardContent>
        </Card>
      </div>
    </form>
  );
}
