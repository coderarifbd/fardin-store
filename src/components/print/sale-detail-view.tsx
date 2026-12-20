"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { cancelSaleAction } from "@/actions/sale";
import { SaleMemo, type MemoPrintMode } from "@/components/print/sale-memo";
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
import type { SaleDetailData } from "@/lib/services/sale";
import type { ShopInfo } from "@/lib/services/setting";

const STATUS_LABELS_BN: Record<DocStatus, string> = {
  DRAFT: "খসড়া",
  POSTED: "সম্পন্ন",
  CANCELLED: "বাতিল",
};

interface SaleDetailViewProps {
  sale: SaleDetailData;
  shop: ShopInfo;
  canManage: boolean;
  initialPrint?: MemoPrintMode | null;
}

export function SaleDetailView({
  sale,
  shop,
  canManage,
  initialPrint,
}: SaleDetailViewProps) {
  const router = useRouter();
  const [printMode, setPrintMode] = useState<MemoPrintMode>(
    initialPrint ?? "thermal",
  );
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    if (!initialPrint) return;
    const timer = window.setTimeout(() => {
      window.print();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [initialPrint]);

  const triggerPrint = (mode: MemoPrintMode) => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const result = await cancelSaleAction({
        id: sale.id,
        reason: cancelReason.trim(),
      });
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("বিক্রয় বাতিল করা হয়েছে এবং স্টক ও হিসাব সমন্বয় হয়েছে");
      setCancelOpen(false);
      setCancelReason("");
      router.refresh();
    });
  };

  const dueDec = toDec(sale.due);

  return (
    <>
      <div className="space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <LinkButton
              variant="ghost"
              size="icon"
              href="/sales"
              aria-label="বিক্রয় তালিকায় ফিরুন"
            >
              <ArrowLeft className="size-4" />
            </LinkButton>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-mono text-2xl font-bold tracking-tight">
                  {sale.invoiceNo}
                </h1>
                <Badge
                  variant={
                    sale.status === "POSTED"
                      ? "secondary"
                      : sale.status === "CANCELLED"
                        ? "destructive"
                        : "outline"
                  }
                >
                  {STATUS_LABELS_BN[sale.status]}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {formatDateBn(sale.date, { withTime: true })} •{" "}
                <Link
                  href={`/customers/${sale.customerId}`}
                  className="hover:underline"
                >
                  {sale.customerName}
                </Link>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => triggerPrint("thermal")}
            >
              <Printer className="mr-1.5 size-4" />
              মেমো প্রিন্ট (৮০মিমি)
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => triggerPrint("a4")}
            >
              <Printer className="mr-1.5 size-4" />
              A4 প্রিন্ট
            </Button>
            {canManage && sale.status === "POSTED" && (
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
          </div>
        </div>

        {/* Info Cards */}
        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">ক্রেতার তথ্য</CardTitle>
            </CardHeader>
            <CardContent className="space-y-1 text-sm">
              <p className="font-medium">
                <Link
                  href={`/customers/${sale.customerId}`}
                  className="hover:underline"
                >
                  {sale.customerName}
                </Link>
              </p>
              <p className="text-muted-foreground">
                ফোন: {sale.customerPhone ?? "—"}
              </p>
              <p className="text-muted-foreground">
                ঠিকানা: {sale.customerAddress ?? "—"}
              </p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">মেমো ও পেমেন্ট তথ্য</CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-2 gap-2 text-sm">
              <div>
                <p className="text-xs text-muted-foreground">বিক্রয়কর্মী</p>
                <p className="font-medium">{sale.cashierName}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground">তারিখ ও সময়</p>
                <p className="font-medium">
                  {formatDateBn(sale.date, { withTime: true })}
                </p>
              </div>
              <div className="col-span-2">
                <p className="text-xs text-muted-foreground">পেমেন্ট মাধ্যম</p>
                {sale.payments.length === 0 ? (
                  <p className="text-muted-foreground">বাকি (কোনো পেমেন্ট নেই)</p>
                ) : (
                  <div className="mt-1 flex flex-wrap gap-1.5">
                    {sale.payments.map((p, idx) => (
                      <Badge key={idx} variant="outline">
                        {p.accountName}: {formatBDT(p.amount)}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Items Table */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">বিক্রীত পণ্য</CardTitle>
            <CardDescription>Sale Line Items</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>#</TableHead>
                    <TableHead>প্রোডাক্ট</TableHead>
                    <TableHead className="text-right">পরিমাণ</TableHead>
                    <TableHead className="text-right">দর</TableHead>
                    <TableHead className="text-right">ছাড়</TableHead>
                    <TableHead className="text-right">মোট</TableHead>
                    {canManage && (
                      <TableHead className="text-right">ক্রয় খরচ</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sale.items.map((item, idx) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-xs text-muted-foreground">
                        {toBanglaDigits(String(idx + 1))}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">
                          {item.productNameBn || item.productName}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {item.productSku} • = {toBanglaDigits(item.qtyBase)}{" "}
                          {item.baseUnitNameBn}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {toBanglaDigits(item.qty)} {item.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs sm:text-sm">
                        {formatBDT(item.unitPrice)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs sm:text-sm">
                        {toDec(item.discount).gt(0)
                          ? formatBDT(item.discount)
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs font-medium sm:text-sm">
                        {formatBDT(item.lineTotal)}
                      </TableCell>
                      {canManage && (
                        <TableCell className="text-right font-mono text-xs text-muted-foreground">
                          {item.costTotal ? formatBDT(item.costTotal) : "—"}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>

            <div className="mt-4 flex flex-col gap-4 border-t pt-4 sm:flex-row sm:justify-between">
              <div className="max-w-md space-y-1 text-sm">
                {sale.note && (
                  <>
                    <p className="text-xs font-medium text-muted-foreground">
                      মন্তব্য
                    </p>
                    <p className="whitespace-pre-line">{sale.note}</p>
                  </>
                )}
              </div>

              <div className="w-full space-y-1.5 text-sm sm:w-72">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">সাবটোটাল</span>
                  <span className="font-mono">{formatBDT(sale.subtotal)}</span>
                </div>
                {toDec(sale.discount).gt(0) && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">ছাড়</span>
                    <span className="font-mono">
                      -{formatBDT(sale.discount)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t pt-1.5 text-base font-bold">
                  <span>সর্বমোট</span>
                  <span className="font-mono">{formatBDT(sale.total)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">পরিশোধ</span>
                  <span className="font-mono">{formatBDT(sale.paid)}</span>
                </div>
                <div className="flex justify-between text-base font-semibold">
                  <span>বাকি</span>
                  <span
                    className={
                      dueDec.gt(0) && sale.status !== "CANCELLED"
                        ? "font-mono text-destructive"
                        : "font-mono"
                    }
                  >
                    {formatBDT(dueDec)}
                  </span>
                </div>
                {canManage && sale.grossProfit !== null && (
                  <div className="flex justify-between border-t pt-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                    <span>মোট লাভ (Gross Profit)</span>
                    <span className="font-mono">
                      {formatBDT(sale.grossProfit)}
                    </span>
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Cancel Dialog */}
        <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>বিক্রয় বাতিল করুন</DialogTitle>
              <DialogDescription>
                মেমো {sale.invoiceNo} বাতিল করলে স্টক ফেরত যাবে, পেমেন্ট রিফান্ড
                হবে এবং কাস্টমারের বাকি সমন্বয় হবে।
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleCancelSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="detail-cancel-reason">বাতিলের কারণ *</Label>
                <Textarea
                  id="detail-cancel-reason"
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
                    "নিশ্চিত বাতিল"
                  )}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Printable 80mm / A4 Memo */}
      <SaleMemo sale={sale} shop={shop} mode={printMode} />
    </>
  );
}
