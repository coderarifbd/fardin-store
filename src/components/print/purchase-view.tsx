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
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelPurchaseAction,
  postDraftPurchaseAction,
} from "@/actions/purchase";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type { DocStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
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
    <div className="space-y-6 print:space-y-4">
      {/* A4 Print Header */}
      <div className="hidden border-b pb-4 print:block">
        <div className="text-center">
          <h1 className="text-2xl font-bold">{shop.shopName}</h1>
          {shop.address && <p className="text-sm">{shop.address}</p>}
          {shop.phone && <p className="text-sm">ফোন: {shop.phone}</p>}
          <p className="mt-2 text-base font-semibold underline underline-offset-4">
            ক্রয় ভাউচার (Purchase Invoice)
          </p>
        </div>

        <div className="mt-4 flex items-start justify-between text-sm">
          <div>
            <p className="font-semibold">সাপ্লায়ার: {purchase.supplierName}</p>
            {purchase.supplierPhone && <p>ফোন: {purchase.supplierPhone}</p>}
            {purchase.supplierAddress && (
              <p>ঠিকানা: {purchase.supplierAddress}</p>
            )}
          </div>
          <div className="text-right">
            <p className="font-mono font-semibold">
              ইনভয়েস: {purchase.invoiceNo}
            </p>
            {purchase.supplierMemoNo && (
              <p>মেমো নং: {purchase.supplierMemoNo}</p>
            )}
            <p>তারিখ: {formatDateBn(purchase.date)}</p>
            <p>স্ট্যাটাস: {STATUS_LABELS_BN[purchase.status]}</p>
          </div>
        </div>
      </div>

      {/* Screen Header */}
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
              <h1 className="font-mono text-2xl font-bold tracking-tight">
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

          {purchase.status === "POSTED" && (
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

      {/* Info Cards (screen) */}
      <div className="grid gap-4 md:grid-cols-2 print:hidden">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">সাপ্লায়ার তথ্য</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <p className="font-medium">
              <Link
                href={`/suppliers/${purchase.supplierId}`}
                className="hover:underline"
              >
                {purchase.supplierName}
              </Link>
            </p>
            <p className="text-muted-foreground">
              ফোন: {purchase.supplierPhone ?? "—"}
            </p>
            <p className="text-muted-foreground">
              ঠিকানা: {purchase.supplierAddress ?? "—"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">ভাউচার তথ্য</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-2 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">তারিখ</p>
              <p className="font-medium">{formatDateBn(purchase.date)}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">মেমো নং</p>
              <p className="font-medium">{purchase.supplierMemoNo ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">পেমেন্ট অ্যাকাউন্ট</p>
              <p className="font-medium">{purchase.accountName ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">তৈরি করেছেন</p>
              <p className="font-medium">{purchase.createdByName}</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Items Table */}
      <Card className="print:border-0 print:shadow-none">
        <CardHeader className="pb-3 print:hidden">
          <CardTitle className="text-base">ক্রয়কৃত পণ্য</CardTitle>
          <CardDescription>Purchase Line Items</CardDescription>
        </CardHeader>
        <CardContent className="print:p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>#</TableHead>
                  <TableHead>প্রোডাক্ট</TableHead>
                  <TableHead className="text-right">পরিমাণ</TableHead>
                  <TableHead className="text-right">দর</TableHead>
                  <TableHead className="text-right">মোট</TableHead>
                  <TableHead className="text-right print:hidden">
                    বেস কস্ট
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {purchase.items.map((item, idx) => (
                  <TableRow key={item.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {toBanglaDigits(String(idx + 1))}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">
                        {item.productNameBn || item.productName}
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {item.productSku} • ={" "}
                        {toBanglaDigits(item.qtyBase)} {item.baseUnitNameBn}
                      </div>
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {toBanglaDigits(item.qty)} {item.unitNameBn}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs sm:text-sm">
                      {formatBDT(item.unitPrice)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs font-medium sm:text-sm">
                      {formatBDT(item.lineTotal)}
                    </TableCell>
                    <TableCell className="text-right font-mono text-xs text-muted-foreground print:hidden">
                      {formatBDT(item.costPerBase)}/{item.baseUnitNameBn}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

          {/* Totals Summary */}
          <div className="mt-4 flex flex-col gap-4 border-t pt-4 sm:flex-row sm:justify-between">
            <div className="max-w-md space-y-1 text-sm">
              {purchase.note && (
                <>
                  <p className="text-xs font-medium text-muted-foreground">
                    মন্তব্য
                  </p>
                  <p className="whitespace-pre-line">{purchase.note}</p>
                </>
              )}
            </div>

            <div className="w-full space-y-1.5 text-sm sm:w-72">
              <div className="flex justify-between">
                <span className="text-muted-foreground">সাবটোটাল</span>
                <span className="font-mono">
                  {formatBDT(purchase.subtotal)}
                </span>
              </div>
              {!toDec(purchase.discount).isZero() && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">ছাড়</span>
                  <span className="font-mono">
                    -{formatBDT(purchase.discount)}
                  </span>
                </div>
              )}
              {!toDec(purchase.transportCost).isZero() && (
                <div className="flex justify-between">
                  <span className="text-muted-foreground">পরিবহন খরচ</span>
                  <span className="font-mono">
                    {formatBDT(purchase.transportCost)}
                  </span>
                </div>
              )}
              <div className="flex justify-between border-t pt-1.5 text-base font-bold">
                <span>সর্বমোট</span>
                <span className="font-mono">{formatBDT(purchase.total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">পরিশোধ</span>
                <span className="font-mono">{formatBDT(purchase.paid)}</span>
              </div>
              <div className="flex justify-between text-base font-semibold">
                <span>বাকি</span>
                <span
                  className={
                    dueDec.gt(0) && purchase.status !== "CANCELLED"
                      ? "font-mono text-destructive print:text-black"
                      : "font-mono"
                  }
                >
                  {formatBDT(dueDec)}
                </span>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {shop.memoFooter && (
        <p className="hidden border-t pt-3 text-center text-xs text-muted-foreground print:block">
          {shop.memoFooter}
        </p>
      )}

      {/* Cancel Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md">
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
