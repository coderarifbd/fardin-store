"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Ban, Loader2, Pencil, Printer, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { cancelSaleAction } from "@/actions/sale";
import { RevisionHistoryCard } from "@/components/print/revision-history-card";
import { SaleMemo, type MemoPrintMode } from "@/components/print/sale-memo";
import { SaleReturnSlip } from "@/components/print/sale-return-slip";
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
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
import type { SaleReturnSlipData } from "@/lib/services/returns";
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
    initialPrint ?? "a4",
  );
  const [activeReturnPrint, setActiveReturnPrint] = useState<{
    slip: SaleReturnSlipData;
    mode: MemoPrintMode;
  } | null>(null);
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

  useEffect(() => {
    const handleAfterPrint = () => {
      setActiveReturnPrint(null);
    };
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const triggerPrint = (mode: MemoPrintMode) => {
    setActiveReturnPrint(null);
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  const triggerReturnSlipPrint = (
    slip: SaleReturnSlipData,
    mode: MemoPrintMode,
  ) => {
    setActiveReturnPrint({ slip, mode });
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

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Screen Header & Controls */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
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
              <h1 className="tabular-nums text-2xl font-bold tracking-tight">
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
              {sale.isRevised && (
                <Badge variant="outline" className="text-xs">
                  সংশোধিত
                </Badge>
              )}
              {sale.returnStatus === "PARTIAL" && (
                <Badge
                  variant="outline"
                  className="border-amber-500 text-amber-700 dark:text-amber-400"
                >
                  আংশিক ফেরত
                </Badge>
              )}
              {sale.returnStatus === "FULL" && (
                <Badge variant="destructive">সম্পূর্ণ ফেরত</Badge>
              )}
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
          {sale.canEdit && (
            <LinkButton variant="outline" href={`/sales/${sale.id}/edit`}>
              <Pencil className="mr-1.5 size-4" />
              এডিট
            </LinkButton>
          )}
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
          {sale.canReturn && (
            <LinkButton variant="outline" href={`/sales/${sale.id}/return`}>
              <RotateCcw className="mr-1.5 size-4" />
              ফেরত নিন
            </LinkButton>
          )}
          {canManage &&
            sale.status === "POSTED" &&
            sale.returns.length === 0 && (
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

      {/* Profit & Note Strip (screen only; cost/profit hidden from CASHIER) */}
      {(canManage || sale.note) && (
        <div className="grid gap-4 sm:grid-cols-3 print:hidden">
          {canManage && sale.costTotal !== null && (
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>ক্রয় খরচ (COGS)</CardDescription>
                <CardTitle className="tabular-nums text-lg">
                  {formatBDT(sale.costTotal)}
                </CardTitle>
              </CardHeader>
            </Card>
          )}
          {canManage && sale.grossProfit !== null && (
            <Card>
              <CardHeader className="pb-2">
                <CardDescription>মোট লাভ (Gross Profit)</CardDescription>
                <CardTitle
                  className={
                    toDec(sale.grossProfit).lt(0)
                      ? "tabular-nums text-lg text-destructive"
                      : "tabular-nums text-lg text-emerald-700 dark:text-emerald-400"
                  }
                >
                  {formatBDT(sale.grossProfit)}
                </CardTitle>
              </CardHeader>
            </Card>
          )}
          {sale.note && (
            <Card className={canManage ? "" : "sm:col-span-3"}>
              <CardHeader className="pb-1">
                <CardDescription>মন্তব্য</CardDescription>
              </CardHeader>
              <CardContent className="whitespace-pre-line text-sm">
                {sale.note}
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* Preview Mode Switcher (screen only) */}
      <div className="flex items-center justify-center gap-2 print:hidden">
        <Button
          type="button"
          size="sm"
          variant={printMode === "a4" ? "default" : "outline"}
          onClick={() => setPrintMode("a4")}
        >
          A4 প্রিভিউ
        </Button>
        <Button
          type="button"
          size="sm"
          variant={printMode === "thermal" ? "default" : "outline"}
          onClick={() => setPrintMode("thermal")}
        >
          ৮০মিমি মেমো প্রিভিউ
        </Button>
      </div>

      {/* White Paper Print Preview & Printed Document */}
      <div className={activeReturnPrint ? "print:hidden" : undefined}>
        <SaleMemo sale={sale} shop={shop} mode={printMode} />
      </div>

      {/* Active Return Slip (only when printing a return slip) */}
      {activeReturnPrint && (
        <SaleReturnSlip
          returnSlip={activeReturnPrint.slip}
          shop={shop}
          mode={activeReturnPrint.mode}
          printOnly
        />
      )}

      {/* Sale Returns History (screen only) */}
      {sale.returns.length > 0 && (
        <Card className="print:hidden">
          <CardHeader>
            <CardTitle className="text-base">বিক্রয় ফেরত তালিকা</CardTitle>
            <CardDescription>
              এই বিক্রয়ের বিপরীতে মোট {toBanglaDigits(String(sale.returns.length))} টি
              ফেরত এন্ট্রি রয়েছে
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {sale.returns.map((ret) => (
              <div
                key={ret.id}
                className="rounded-lg border p-3 sm:p-4 space-y-2"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold">
                      {formatDateBn(ret.date, { withTime: true })} • মোট ফেরত:{" "}
                      <span className="tabular-nums text-destructive">
                        {formatBDT(ret.total)}
                      </span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      গ্রহণকারী: {ret.createdByName}
                      {ret.note ? ` • ${ret.note}` : ""}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => triggerReturnSlipPrint(ret, "thermal")}
                    >
                      <Printer className="mr-1 size-3.5" />
                      স্লিপ (৮০মিমি)
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => triggerReturnSlipPrint(ret, "a4")}
                    >
                      <Printer className="mr-1 size-3.5" />
                      A4 স্লিপ
                    </Button>
                  </div>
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
      <RevisionHistoryCard revisions={sale.revisions} />

      {/* Cancel Dialog */}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent className="sm:max-w-md print:hidden">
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
  );
}
