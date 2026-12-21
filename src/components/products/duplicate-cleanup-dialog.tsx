"use client";

import { useCallback, useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  cleanupDuplicateProductsAction,
  findDuplicateProductsAction,
} from "@/actions/product";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toBanglaDigits } from "@/lib/money";
import type { DuplicateProductsReport } from "@/lib/services/product";

interface DuplicateCleanupDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DuplicateCleanupDialog({
  open,
  onOpenChange,
}: DuplicateCleanupDialogProps) {
  const router = useRouter();
  const [report, setReport] = useState<DuplicateProductsReport | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isScanning, startScan] = useTransition();
  const [isCleaning, startClean] = useTransition();

  const runScan = useCallback(() => {
    startScan(async () => {
      const res = await findDuplicateProductsAction();
      if (res.error || !res.report) {
        toast.error(res.error ?? "ডুপ্লিকেট প্রোডাক্ট চেক করা যায়নি");
        return;
      }
      setReport(res.report);
      // Pre-select every safe-to-delete duplicate
      const safeIds = new Set<string>();
      for (const g of res.report.groups) {
        for (const d of g.duplicates) {
          if (d.canDelete) safeIds.add(d.id);
        }
      }
      setSelectedIds(safeIds);
    });
  }, []);

  useEffect(() => {
    if (open) {
      runScan();
    }
  }, [open, runScan]);

  const allSafeIds = useMemo(() => {
    if (!report) return [];
    const list: string[] = [];
    for (const g of report.groups) {
      for (const d of g.duplicates) {
        if (d.canDelete) list.push(d.id);
      }
    }
    return list;
  }, [report]);

  const allSelected =
    allSafeIds.length > 0 && allSafeIds.every((id) => selectedIds.has(id));

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(allSafeIds));
    }
  };

  const handleConfirmCleanup = () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;

    startClean(async () => {
      const res = await cleanupDuplicateProductsAction(ids);
      setConfirmOpen(false);
      if (res.error || !res.result) {
        toast.error(res.error ?? "ডুপ্লিকেট ক্লিনআপ করা যায়নি");
        return;
      }

      if (res.result.deletedCount > 0) {
        toast.success(
          `${toBanglaDigits(String(res.result.deletedCount))}টি ডুপ্লিকেট প্রোডাক্ট সফলভাবে ডিলিট করা হয়েছে`,
        );
      } else {
        toast.info("ডিলিট করার মতো কোনো নিরাপদ ডুপ্লিকেট পাওয়া যায়নি");
      }

      router.refresh();
      runScan();
    });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="flex max-h-[88dvh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CopyCheck className="size-5 text-primary" />
              ডুপ্লিকেট প্রোডাক্ট চেক ও ক্লিনআপ
            </DialogTitle>
            <DialogDescription>
              একই নাম ও ব্র্যান্ডের ডুপ্লিকেট প্রোডাক্ট শনাক্ত করে। শুধুমাত্র ০
              স্টক এবং কোনো ক্রয়/বিক্রয়/মুভমেন্ট নেই এমন ডুপ্লিকেটই ডিলিট করা
              হবে — মূল প্রোডাক্ট ও হিসাব সম্পূর্ণ সুরক্ষিত থাকবে।
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            {isScanning && !report ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
                <Loader2 className="size-6 animate-spin text-primary" />
                <span>ডুপ্লিকেট প্রোডাক্ট খোঁজা হচ্ছে…</span>
              </div>
            ) : report && report.groupCount === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-12 text-center px-4">
                <CheckCircle2 className="size-10 text-emerald-600" />
                <p className="text-sm font-semibold">
                  কোনো ডুপ্লিকেট প্রোডাক্ট পাওয়া যায়নি!
                </p>
                <p className="text-xs text-muted-foreground">
                  মোট {toBanglaDigits(String(report.totalProducts))}টি প্রোডাক্ট
                  যাচাই করা হয়েছে।
                </p>
              </div>
            ) : report ? (
              <div className="space-y-3">
                {/* Summary strip */}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/50 px-3 py-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="secondary">
                      ডুপ্লিকেট গ্রুপ:{" "}
                      {toBanglaDigits(String(report.groupCount))}
                    </Badge>
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">
                      নিরাপদে ডিলিটযোগ্য:{" "}
                      {toBanglaDigits(String(report.safeDeletableCount))}
                    </Badge>
                    {report.unsafeCount > 0 && (
                      <Badge
                        variant="outline"
                        className="border-amber-500 text-amber-700 dark:text-amber-400"
                      >
                        লেনদেনযুক্ত (স্কিপ):{" "}
                        {toBanglaDigits(String(report.unsafeCount))}
                      </Badge>
                    )}
                  </div>

                  {allSafeIds.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={toggleAll}
                      disabled={isCleaning}
                    >
                      {allSelected ? "সব বাতিল করুন" : "সব নিরাপদ নির্বাচন"}
                    </Button>
                  )}
                </div>

                {/* Duplicate Groups */}
                <div className="space-y-2.5">
                  {report.groups.map((group) => (
                    <div
                      key={group.key}
                      className="rounded-lg border bg-card p-3 space-y-2"
                    >
                      {/* Keeper row */}
                      <div className="flex flex-wrap items-start justify-between gap-2 border-b pb-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge
                              variant="outline"
                              className="border-emerald-500 text-[10px] text-emerald-700 dark:text-emerald-400"
                            >
                              <ShieldCheck className="mr-1 size-3" />
                              মূল (রাখা হবে)
                            </Badge>
                            <span className="tabular-nums text-xs font-semibold">
                              {group.keeper.sku}
                            </span>
                            {group.keeper.brandName && (
                              <span className="text-xs text-muted-foreground">
                                · {group.keeper.brandName}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 break-words text-sm font-semibold leading-snug">
                            {group.keeper.nameBn || group.keeper.name}
                          </p>
                          {group.keeper.nameBn && (
                            <p className="break-words text-xs text-muted-foreground">
                              {group.keeper.name}
                            </p>
                          )}
                        </div>
                        <div className="shrink-0 text-right text-xs tabular-nums">
                          <p className="font-medium">
                            স্টক: {toBanglaDigits(group.keeper.stockQty)}{" "}
                            {group.keeper.baseUnitNameBn}
                          </p>
                          <p className="text-muted-foreground">
                            {group.keeper.categoryName}
                          </p>
                        </div>
                      </div>

                      {/* Duplicate candidates */}
                      <div className="space-y-1.5">
                        {group.duplicates.map((dup) => {
                          const checked = selectedIds.has(dup.id);
                          return (
                            <label
                              key={dup.id}
                              className={`flex items-start gap-2.5 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                                dup.canDelete
                                  ? checked
                                    ? "cursor-pointer border-destructive/40 bg-destructive/5"
                                    : "cursor-pointer hover:bg-muted/40"
                                  : "cursor-not-allowed bg-muted/30 opacity-80"
                              }`}
                            >
                              <input
                                type="checkbox"
                                className="mt-0.5 size-4 accent-destructive"
                                checked={checked}
                                disabled={!dup.canDelete || isCleaning}
                                onChange={() => toggleId(dup.id)}
                              />
                              <div className="min-w-0 flex-1 space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="tabular-nums font-semibold">
                                      {dup.sku}
                                    </span>
                                    <span className="text-muted-foreground">
                                      · স্টক: {toBanglaDigits(dup.stockQty)}{" "}
                                      {dup.baseUnitNameBn}
                                    </span>
                                  </div>
                                  {dup.canDelete ? (
                                    <Badge
                                      variant="destructive"
                                      className="h-4 px-1.5 text-[10px]"
                                    >
                                      ডিলিটযোগ্য (০ লেনদেন)
                                    </Badge>
                                  ) : (
                                    <Badge
                                      variant="outline"
                                      className="h-4 border-amber-500 px-1.5 text-[10px] text-amber-700 dark:text-amber-400"
                                    >
                                      <AlertTriangle className="mr-1 size-2.5" />
                                      স্কিপ
                                    </Badge>
                                  )}
                                </div>
                                {dup.blockedReason && (
                                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                                    {dup.blockedReason}
                                  </p>
                                )}
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          <DialogFooter className="flex-col gap-2 border-t pt-3 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={runScan}
              disabled={isScanning || isCleaning}
            >
              <RefreshCw
                className={`mr-1.5 size-3.5 ${isScanning ? "animate-spin" : ""}`}
              />
              আবার চেক করুন
            </Button>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                disabled={isCleaning}
              >
                বন্ধ করুন
              </Button>
              {allSafeIds.length > 0 && (
                <Button
                  type="button"
                  variant="destructive"
                  disabled={selectedIds.size === 0 || isCleaning || isScanning}
                  onClick={() => setConfirmOpen(true)}
                >
                  {isCleaning ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <Trash2 className="mr-1.5 size-4" />
                  )}
                  নির্বাচিত ডিলিট করুন (
                  {toBanglaDigits(String(selectedIds.size))})
                </Button>
              )}
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="ডুপ্লিকেট প্রোডাক্ট ডিলিট করবেন?"
        description={`নির্বাচিত ${toBanglaDigits(String(selectedIds.size))}টি ০-স্টক ও ০-লেনদেনের ডুপ্লিকেট প্রোডাক্ট স্থায়ীভাবে মুছে ফেলা হবে। মূল প্রোডাক্ট ও কোনো লেনদেনের কোনো ক্ষতি হবে না এবং অডিট লগ সংরক্ষিত থাকবে।`}
        confirmLabel="নিশ্চিত ডিলিট করুন"
        loading={isCleaning}
        onConfirm={handleConfirmCleanup}
      />
    </>
  );
}
