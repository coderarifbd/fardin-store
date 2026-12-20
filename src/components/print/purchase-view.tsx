"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Loader2,
  Pencil,
  Printer,
  RotateCcw,
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelPurchaseAction,
  postDraftPurchaseAction,
} from "@/actions/purchase";
import { PrintDocument } from "@/components/print/print-document";
import { RevisionHistoryCard } from "@/components/print/revision-history-card";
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
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import { Textarea } from "@/components/ui/textarea";
import type { DocStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import type { PurchaseDetailData } from "@/lib/services/purchase";
import type { ShopInfo } from "@/lib/services/setting";

const STATUS_LABELS_BN: Record<DocStatus, string> = {
  DRAFT: "খসড়া",
  POSTED: "পোস্টেড",
  CANCELLED: "বাতিল",
};

interface PurchaseViewProps {
  purchase: PurchaseDetailData;
  shop: ShopInfo;
}

export function PurchaseView({ purchase, shop }: PurchaseViewProps) {
  const router = useRouter();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  const dueDec = toDec(purchase.due);

  const handlePostDraft = () => {
    if (!window.confirm("খসড়া ক্রয়টি পোস্ট করতে চান? স্টক ও হিসাব আপডেট হবে।")) {
      return;
    }
    startTransition(async () => {
      const result = await postDraftPurchaseAction(
        purchase.id,
        purchase.accountId ?? undefined,
      );
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ক্রয় সফলভাবে পোস্ট করা হয়েছে");
      router.refresh();
    });
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const result = await cancelPurchaseAction({
        id: purchase.id,
        reason: cancelReason.trim(),
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ক্রয় বাতিল করা হয়েছে এবং স্টক ও হিসাব সমন্বয় করা হয়েছে");
      setCancelOpen(false);
      setCancelReason("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Screen Header & Action Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/purchases"
            aria-label="ক্রয় তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="tabular-nums text-2xl font-bold tracking-tight">
                {purchase.invoiceNo}
              </h1>
              <Badge
                variant={
                  purchase.status === "POSTED"
                    ? "secondary"
                    : purchase.status === "CANCELLED"
                      ? "destructive"
                      : "outline"
                }
              >
                {STATUS_LABELS_BN[purchase.status]}
              </Badge>
              {purchase.isRevised && (
                <Badge variant="outline" className="text-xs">
                  সংশোধিত
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">
              {formatDateBn(purchase.date)} •{" "}
              <Link
                href={`/suppliers/${purchase.supplierId}`}
                className="underline-offset-2 hover:underline"
              >
                {purchase.supplierName}
              </Link>
              {purchase.supplierMemoNo
                ? ` • মেমো: ${purchase.supplierMemoNo}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {purchase.status === "DRAFT" && (
            <>
              <LinkButton
                variant="outline"
                href={`/purchases/${purchase.id}/edit`}
              >
                <Pencil className="mr-1.5 size-4" />
                সম্পাদনা
              </LinkButton>
              <Button
                type="button"
                onClick={handlePostDraft}
                disabled={isPending}
              >
                {isPending ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="mr-1.5 size-4" />
                )}
                পোস্ট করুন
              </Button>
            </>
          )}

          {purchase.canEditPosted && (
            <LinkButton
              variant="outline"
              href={`/purchases/${purchase.id}/edit`}
            >
              <Pencil className="mr-1.5 size-4" />
              এডিট
            </LinkButton>
          )}

          {purchase.hasReturnableItems && (
            <LinkButton
              variant="outline"
              href={`/purchases/${purchase.id}/return`}
            >
              <RotateCcw className="mr-1.5 size-4" />
              সাপ্লায়ারকে ফেরত
            </LinkButton>
          )}

          {purchase.status === "POSTED" && purchase.returns.length === 0 && (
            <Button
              type="button"
              variant="destructive"
              onClick={() => setCancelOpen(true)}
              disabled={isPending}
            >
              <Ban className="mr-1.5 size-4" />
              বাতিল করুন
            </Button>
          )}

          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
          >
            <Printer className="mr-1.5 size-4" />
            প্রিন্ট (A4)
          </Button>
        </div>
      </div>

      {/* White Paper A4 Purchase Invoice */}
      <PrintDocument size="a4">
        <div className="text-sm text-black">
          <div className="border-b-2 border-black pb-3 text-center">
            <h2 className="text-2xl font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-sm">{shop.address}</p>}
            {shop.phone && (
              <p className="text-sm">ফোন: {toBanglaDigits(shop.phone)}</p>
            )}
            <p className="mt-2 text-base font-semibold underline underline-offset-4">
              ক্রয় ভাউচার (Purchase Invoice)
            </p>
          </div>

          <div className="my-4 flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-start">
            <div className="space-y-0.5">
              <p className="font-semibold">
                সাপ্লায়ার: {purchase.supplierName}
              </p>
              {purchase.supplierPhone && (
                <p>ফোন: {toBanglaDigits(purchase.supplierPhone)}</p>
              )}
              {purchase.supplierAddress && (
                <p>ঠিকানা: {purchase.supplierAddress}</p>
              )}
            </div>
            <div className="space-y-0.5 sm:text-right">
              <p className="tabular-nums font-semibold">
                ইনভয়েস: {purchase.invoiceNo}
                {purchase.isRevised && (
                  <span className="ml-2 rounded border border-black px-1.5 py-0.5 text-[11px] font-medium">
                    সংশোধিত
                  </span>
                )}
              </p>
              {purchase.supplierMemoNo && (
                <p>মেমো নং: {purchase.supplierMemoNo}</p>
              )}
              <p>তারিখ: {formatDateBn(purchase.date)}</p>
              <p>স্ট্যাটাস: {STATUS_LABELS_BN[purchase.status]}</p>
              {purchase.accountName && (
                <p>পেমেন্ট অ্যাকাউন্ট: {purchase.accountName}</p>
              )}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-black text-sm">
              <thead>
                <tr className="border-b-2 border-black">
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    ক্রম
                  </th>
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    প্রোডাক্ট
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    পরিমাণ
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    দর
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    মোট
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold print:hidden">
                    বেস কস্ট
                  </th>
                </tr>
              </thead>
              <tbody>
                {purchase.items.map((item, idx) => (
                  <tr key={item.id}>
                    <td className="border border-black px-2 py-1.5">
                      {toBanglaDigits(String(idx + 1))}
                    </td>
                    <td className="border border-black px-2 py-1.5">
                      <div className="font-medium">
                        {item.productNameBn || item.productName}
                      </div>
                      <div className="text-xs text-zinc-600 print:text-black">
                        {item.productSku} • = {toBanglaDigits(item.qtyBase)}{" "}
                        {item.baseUnitNameBn}
                      </div>
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                      {toBanglaDigits(item.qty)} {item.unitNameBn}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                      {formatBDTBn(item.unitPrice)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                      {formatBDTBn(item.lineTotal)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right text-xs whitespace-nowrap print:hidden">
                      {formatBDTBn(item.costPerBase)}/{item.baseUnitNameBn}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row">
            <div className="max-w-md space-y-1 text-xs">
              {purchase.note && (
                <>
                  <p className="font-semibold">মন্তব্য:</p>
                  <p className="whitespace-pre-line">{purchase.note}</p>
                </>
              )}
              <p className="pt-2">তৈরি করেছেন: {purchase.createdByName}</p>
            </div>

            <div className="w-full space-y-1 text-sm sm:w-64">
              <div className="flex justify-between">
                <span>সাবটোটাল:</span>
                <span>{formatBDTBn(purchase.subtotal)}</span>
              </div>
              {!toDec(purchase.discount).isZero() && (
                <div className="flex justify-between">
                  <span>ছাড়:</span>
                  <span>-{formatBDTBn(purchase.discount)}</span>
                </div>
              )}
              {!toDec(purchase.transportCost).isZero() && (
                <div className="flex justify-between">
                  <span>পরিবহন খরচ:</span>
                  <span>{formatBDTBn(purchase.transportCost)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-black pt-1 text-base font-bold">
                <span>সর্বমোট:</span>
                <span>{formatBDTBn(purchase.total)}</span>
              </div>
              <div className="flex justify-between">
                <span>পরিশোধ:</span>
                <span>{formatBDTBn(purchase.paid)}</span>
              </div>
              <div className="flex justify-between text-base font-bold">
                <span>বাকি:</span>
                <span>{formatBDTBn(dueDec)}</span>
              </div>
            </div>
          </div>

          {shop.memoFooter && (
            <p className="mt-8 border-t border-black pt-2 text-center text-xs">
              {shop.memoFooter}
            </p>
          )}
        </div>
      </PrintDocument>

      {/* Purchase Returns History (screen only) */}
      {purchase.returns.length > 0 && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">ক্রয় ফেরত তালিকা</CardTitle>
            <CardDescription>
              এই ক্রয়ের বিপরীতে মোট{" "}
              {toBanglaDigits(String(purchase.returns.length))} টি ফেরত এন্ট্রি
              রয়েছে
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {purchase.returns.map((ret) => (
              <div
                key={ret.id}
                className="space-y-2 rounded-lg border p-3 sm:p-4"
              >
                <div>
                  <p className="text-sm font-semibold">
                    {formatDateBn(ret.date, { withTime: true })} • মোট ফেরত:{" "}
                    <span className="tabular-nums text-destructive">
                      {formatBDT(ret.total)}
                    </span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    এন্ট্রি: {ret.createdByName}
                    {ret.note ? ` • ${ret.note}` : ""}
                  </p>
                </div>
                <div className="divide-y rounded-md border bg-muted/20 text-xs sm:text-sm">
                  {ret.items.map((ri, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-3 py-1.5"
                    >
                      <span>{ri.productNameBn || ri.productName}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {toBanglaDigits(ri.qty)} {ri.unitNameBn} —{" "}
                        <strong className="text-foreground">
                          {formatBDT(ri.amount)}
                        </strong>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Revision History (screen only) */}
      <RevisionHistoryCard revisions={purchase.revisions} />

      {/* Cancel Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md print:hidden">
          <DialogHeader>
            <DialogTitle>ক্রয় বাতিল করুন</DialogTitle>
            <DialogDescription>
              ইনভয়েস {purchase.invoiceNo} বাতিল করলে স্টক, গড় ক্রয়মূল্য,
              পেমেন্ট ও সাপ্লায়ারের বাকি রিভার্স হয়ে যাবে।
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cancel-reason">বাতিলের কারণ *</Label>
              <Textarea
                id="cancel-reason"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="যেমন: ভুল এন্ট্রি বা পণ্য ফেরত"
                rows={3}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCancelOpen(false)}
                disabled={isPending}
              >
                বন্ধ করুন
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={isPending}
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    বাতিল হচ্ছে...
                  </>
                ) : (
                  "নিশ্চিত বাতিল করুন"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
