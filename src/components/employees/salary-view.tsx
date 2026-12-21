"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  ArrowLeft,
  Ban,
  Banknote,
  CheckCircle2,
  Loader2,
  Printer,
} from "lucide-react";
import { toast } from "sonner";
import {
  cancelSalaryPaymentAction,
  payEmployeeSalaryAction,
  paySalaryBulkAction,
} from "@/actions/employees";
import { SalarySlip } from "@/components/print/salary-slip";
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
import { formatYearMonthBn } from "@/lib/employee-labels";
import { add, formatBDT, round2, sub, toBanglaDigits, toDec } from "@/lib/money";
import type {
  MonthlySalarySheetData,
  SalarySheetEmployeeRow,
  SalarySlipData,
} from "@/lib/services/salary";
import type { ShopInfo } from "@/lib/services/setting";

interface RowInputState {
  bonus: string;
  otherDeduction: string;
  advanceAdjusted: string;
}

function safeDec(v: string): Decimal {
  const t = v.trim();
  if (!t || Number.isNaN(Number(t))) return new Decimal(0);
  const d = round2(t);
  return d.lt(0) ? new Decimal(0) : d;
}

interface SalaryViewProps {
  sheet: MonthlySalarySheetData;
  shop: ShopInfo;
  isOwner: boolean;
}

export function SalaryView({ sheet, shop, isOwner }: SalaryViewProps) {
  const router = useRouter();
  const [accountId, setAccountId] = useState(sheet.accounts[0]?.id ?? "");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, RowInputState>>(() => {
    const init: Record<string, RowInputState> = {};
    for (const r of sheet.rows) {
      init[r.employeeId] = {
        bonus: "0",
        otherDeduction: "0",
        advanceAdjusted: "0",
      };
    }
    return init;
  });

  const [printingSlip, setPrintingSlip] = useState<SalarySlipData | null>(null);
  const [cancelTarget, setCancelTarget] = useState<SalarySlipData | null>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  useEffect(() => {
    const handleAfterPrint = () => setPrintingSlip(null);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const triggerSlipPrint = (slip: SalarySlipData) => {
    setPrintingSlip(slip);
    window.setTimeout(() => window.print(), 80);
  };

  const updateDraft = (
    employeeId: string,
    field: keyof RowInputState,
    value: string,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [employeeId]: {
        ...(prev[employeeId] ?? {
          bonus: "0",
          otherDeduction: "0",
          advanceAdjusted: "0",
        }),
        [field]: value,
      },
    }));
  };

  const computeRowNet = (row: SalarySheetEmployeeRow): Decimal => {
    const d = drafts[row.employeeId] ?? {
      bonus: "0",
      otherDeduction: "0",
      advanceAdjusted: "0",
    };
    const basic = round2(row.basic);
    const bonus = safeDec(d.bonus);
    const totalDed = round2(
      add(round2(row.autoDeduction), safeDec(d.otherDeduction)),
    );
    const adv = safeDec(d.advanceAdjusted);
    return round2(sub(sub(add(basic, bonus), totalDed), adv));
  };

  const handlePaySingle = (row: SalarySheetEmployeeRow) => {
    if (!accountId) {
      toast.error("বেতন প্রদানের অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }
    const d = drafts[row.employeeId] ?? {
      bonus: "0",
      otherDeduction: "0",
      advanceAdjusted: "0",
    };
    const advDec = safeDec(d.advanceAdjusted);
    if (advDec.gt(toDec(row.outstandingAdvance))) {
      toast.error(
        `"${row.name}" এর অগ্রিম কর্তন বকেয়া অগ্রিম (${formatBDT(row.outstandingAdvance)}) এর বেশি হতে পারবে না`,
      );
      return;
    }
    const net = computeRowNet(row);
    if (net.lt(0)) {
      toast.error("নিট প্রদেয় বেতন নেগেটিভ হতে পারবে না");
      return;
    }

    startTransition(async () => {
      const res = await payEmployeeSalaryAction({
        employeeId: row.employeeId,
        month: sheet.month,
        accountId,
        bonus: safeDec(d.bonus).toFixed(2),
        otherDeduction: safeDec(d.otherDeduction).toFixed(2),
        advanceAdjusted: advDec.toFixed(2),
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(`"${row.name}" এর বেতন সফলভাবে পরিশোধ করা হয়েছে`);
      setSelectedIds((prev) => prev.filter((id) => id !== row.employeeId));
      router.refresh();
    });
  };

  const handlePayBulk = () => {
    if (!accountId) {
      toast.error("বেতন প্রদানের অ্যাকাউন্ট নির্বাচন করুন");
      return;
    }
    const targetRows = sheet.rows.filter(
      (r) => !r.paidPayment && selectedIds.includes(r.employeeId),
    );
    if (targetRows.length === 0) {
      toast.error("কমপক্ষে একজন অপরিশোধিত কর্মচারী নির্বাচন করুন");
      return;
    }

    const payloadRows: Array<{
      employeeId: string;
      bonus: string;
      otherDeduction: string;
      advanceAdjusted: string;
    }> = [];
    for (const row of targetRows) {
      const d = drafts[row.employeeId] ?? {
        bonus: "0",
        otherDeduction: "0",
        advanceAdjusted: "0",
      };
      const advDec = safeDec(d.advanceAdjusted);
      if (advDec.gt(toDec(row.outstandingAdvance))) {
        toast.error(
          `"${row.name}" এর অগ্রিম কর্তন বকেয়া অগ্রিমের চেয়ে বেশি`,
        );
        return;
      }
      if (computeRowNet(row).lt(0)) {
        toast.error(`"${row.name}" এর নিট বেতন নেগেটিভ`);
        return;
      }
      payloadRows.push({
        employeeId: row.employeeId,
        bonus: safeDec(d.bonus).toFixed(2),
        otherDeduction: safeDec(d.otherDeduction).toFixed(2),
        advanceAdjusted: advDec.toFixed(2),
      });
    }

    startTransition(async () => {
      const res = await paySalaryBulkAction({
        month: sheet.month,
        accountId,
        rows: payloadRows,
      });
      if (res.error) {
        toast.error(res.error);
        router.refresh();
        return;
      }
      toast.success(
        `${toBanglaDigits(String(res.paidCount ?? payloadRows.length))} জন কর্মচারীর বেতন পরিশোধ করা হয়েছে`,
      );
      setSelectedIds([]);
      router.refresh();
    });
  };

  const handleCancelSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 2) {
      toast.error("বাতিলের কারণ লিখুন");
      return;
    }

    startTransition(async () => {
      const res = await cancelSalaryPaymentAction({
        salaryPaymentId: cancelTarget.id,
        reason: cancelReason.trim(),
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("বেতন এন্ট্রি বাতিল হয়েছে এবং ক্যাশ ও অগ্রিম পুনরুদ্ধার হয়েছে");
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    });
  };

  const unpaidRows = sheet.rows.filter((r) => !r.paidPayment);
  const allUnpaidSelected =
    unpaidRows.length > 0 &&
    unpaidRows.every((r) => selectedIds.includes(r.employeeId));

  const toggleAllUnpaid = () => {
    if (allUnpaidSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(unpaidRows.map((r) => r.employeeId));
    }
  };

  const selectedAccount = sheet.accounts.find((a) => a.id === accountId);

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <LinkButton
              variant="ghost"
              size="icon"
              href="/employees"
              aria-label="কর্মচারী তালিকায় ফিরুন"
            >
              <ArrowLeft className="size-4" />
            </LinkButton>
            <div>
              <h1 className="text-2xl font-bold tracking-tight">
                বেতন শিট — {formatYearMonthBn(sheet.month)}
              </h1>
              <p className="text-sm text-muted-foreground">
                মাসের দিন: {toBanglaDigits(String(sheet.daysInMonth))} দিন •
                পরিশোধিত: {toBanglaDigits(String(sheet.paidCount))} /{" "}
                {toBanglaDigits(String(sheet.rows.length))} জন
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="month"
              value={sheet.month}
              onChange={(e) => {
                if (e.target.value) {
                  router.push(`/employees/salary?month=${e.target.value}`);
                }
              }}
              className="w-40"
            />

            <Select
              value={accountId}
              onValueChange={(v) => {
                if (v) setAccountId(v);
              }}
            >
              <SelectTrigger className="w-48">
                <span className="truncate">
                  {selectedAccount
                    ? `${selectedAccount.name} (${formatBDT(selectedAccount.balance)})`
                    : "অ্যাকাউন্ট নির্বাচন করুন"}
                </span>
              </SelectTrigger>
              <SelectContent>
                {sheet.accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name} ({formatBDT(a.balance)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            {selectedIds.length > 0 && (
              <Button
                type="button"
                onClick={handlePayBulk}
                disabled={isPending}
              >
                {isPending ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <Banknote className="mr-1.5 size-4" />
                )}
                নির্বাচিতদের বেতন দিন ({toBanglaDigits(String(selectedIds.length))}{" "}
                জন)
              </Button>
            )}
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="text-xs sm:text-sm">
                মোট মূল বেতন
              </CardDescription>
              <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold sm:text-2xl">
                {formatBDT(sheet.totalBasic)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="text-xs sm:text-sm">
                পরিশোধিত (নিট)
              </CardDescription>
              <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold text-emerald-700 sm:text-2xl dark:text-emerald-400">
                {formatBDT(sheet.totalPaidNet)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card className="col-span-2 sm:col-span-1">
            <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
              <CardDescription className="text-xs sm:text-sm">
                অপরিশোধিত কর্মচারী
              </CardDescription>
              <CardTitle className="whitespace-nowrap text-lg font-bold sm:text-2xl">
                {toBanglaDigits(String(unpaidRows.length))} জন
              </CardTitle>
            </CardHeader>
          </Card>
        </div>

        {/* Salary Sheet Table / Mobile Cards */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">কর্মচারীভিত্তিক হিসাব</CardTitle>
            <CardDescription>
              অনুপস্থিতি কর্তন = (মূল বেতন ÷ মাসের দিন) × (অনুপস্থিত + ০.৫ ×
              অর্ধদিবস)। নিট প্রদেয় = মূল বেতন + বোনাস − মোট কর্তন − অগ্রিম
              সমন্বয়।
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sheet.rows.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                এই মাসের জন্য কোনো যোগ্য সক্রিয় কর্মচারী নেই
              </p>
            ) : (
              <>
                {/* Mobile Stacked Cards (< md) */}
                <div className="space-y-3 md:hidden">
                  {sheet.rows.map((row) => {
                    const paid = row.paidPayment;
                    const d = drafts[row.employeeId] ?? {
                      bonus: "0",
                      otherDeduction: "0",
                      advanceAdjusted: "0",
                    };
                    const net = paid
                      ? round2(paid.netPaid)
                      : computeRowNet(row);

                    return (
                      <div
                        key={row.employeeId}
                        className="space-y-2.5 rounded-lg border bg-card p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <Link
                              href={`/employees/${row.employeeId}`}
                              className="block break-words text-sm font-semibold hover:underline"
                            >
                              {row.name}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {row.designation ?? "কর্মচারী"} · মূল:{" "}
                              <span className="tabular-nums">
                                {formatBDT(row.basic)}
                              </span>
                            </p>
                            <p className="mt-0.5 text-xs">
                              <span className="text-emerald-700 dark:text-emerald-400">
                                উ:{toBanglaDigits(String(row.presentDays))}
                              </span>{" "}
                              <span className="text-destructive">
                                অ:{toBanglaDigits(String(row.absentDays))}
                              </span>{" "}
                              <span className="text-amber-700 dark:text-amber-400">
                                অর্ধ:{toBanglaDigits(String(row.halfDays))}
                              </span>{" "}
                              · কর্তন:{" "}
                              <span className="tabular-nums">
                                {formatBDT(row.autoDeduction)}
                              </span>
                            </p>
                          </div>
                          {paid ? (
                            <Badge variant="secondary" className="shrink-0 gap-1">
                              <CheckCircle2 className="size-3 text-emerald-600" />
                              পরিশোধিত
                            </Badge>
                          ) : null}
                        </div>

                        {!paid && (
                          <div className="grid grid-cols-1 gap-2 border-t pt-2.5">
                            <div className="grid grid-cols-2 gap-2">
                              <div className="space-y-1">
                                <Label className="text-xs">বোনাস (৳)</Label>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="1"
                                  value={d.bonus}
                                  onChange={(e) =>
                                    updateDraft(
                                      row.employeeId,
                                      "bonus",
                                      e.target.value,
                                    )
                                  }
                                  className="h-10 text-right tabular-nums"
                                  disabled={isPending}
                                />
                              </div>
                              <div className="space-y-1">
                                <Label className="text-xs">অন্যান্য কর্তন (৳)</Label>
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="1"
                                  value={d.otherDeduction}
                                  onChange={(e) =>
                                    updateDraft(
                                      row.employeeId,
                                      "otherDeduction",
                                      e.target.value,
                                    )
                                  }
                                  className="h-10 text-right tabular-nums"
                                  disabled={isPending}
                                />
                              </div>
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">
                                অগ্রিম কর্তন (বকেয়া:{" "}
                                {formatBDT(row.outstandingAdvance)})
                              </Label>
                              <Input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                max={row.outstandingAdvance}
                                step="1"
                                value={d.advanceAdjusted}
                                onChange={(e) =>
                                  updateDraft(
                                    row.employeeId,
                                    "advanceAdjusted",
                                    e.target.value,
                                  )
                                }
                                disabled={
                                  isPending ||
                                  toDec(row.outstandingAdvance).lte(0)
                                }
                                className="h-10 text-right tabular-nums"
                              />
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 border-t pt-2.5">
                          <div>
                            <span className="block text-[11px] text-muted-foreground">
                              নিট প্রদেয়
                            </span>
                            <span
                              className={
                                net.lt(0)
                                  ? "whitespace-nowrap text-base font-bold tabular-nums text-destructive"
                                  : "whitespace-nowrap text-base font-bold tabular-nums"
                              }
                            >
                              {formatBDT(net)}
                            </span>
                          </div>
                          {paid ? (
                            <div className="flex items-center gap-1.5">
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-10"
                                onClick={() => triggerSlipPrint(paid)}
                              >
                                <Printer className="mr-1 size-4" />
                                স্লিপ
                              </Button>
                              {isOwner && (
                                <Button
                                  type="button"
                                  size="icon"
                                  variant="outline"
                                  className="size-10"
                                  onClick={() => {
                                    setCancelTarget(paid);
                                    setCancelReason("");
                                  }}
                                  aria-label="বেতন বাতিল"
                                >
                                  <Ban className="size-4 text-destructive" />
                                </Button>
                              )}
                            </div>
                          ) : (
                            <Button
                              type="button"
                              className="h-10"
                              onClick={() => handlePaySingle(row)}
                              disabled={isPending || net.lt(0)}
                            >
                              <Banknote className="mr-1.5 size-4" />
                              বেতন দিন
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Desktop Table (md+) */}
                <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-8">
                        {unpaidRows.length > 0 && (
                          <input
                            type="checkbox"
                            checked={allUnpaidSelected}
                            onChange={toggleAllUnpaid}
                            aria-label="সব অপরিশোধিত নির্বাচন করুন"
                          />
                        )}
                      </TableHead>
                      <TableHead>কর্মচারী</TableHead>
                      <TableHead className="text-right">মূল বেতন</TableHead>
                      <TableHead className="text-center">হাজিরা</TableHead>
                      <TableHead className="text-right">স্বয়ংক্রিয় কর্তন</TableHead>
                      <TableHead className="w-28 text-right">বোনাস</TableHead>
                      <TableHead className="w-28 text-right">অন্যান্য কর্তন</TableHead>
                      <TableHead className="w-36 text-right">
                        অগ্রিম (এই মাসে কাটা)
                      </TableHead>
                      <TableHead className="text-right">নিট প্রদেয়</TableHead>
                      <TableHead className="text-right">অ্যাকশন</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sheet.rows.map((row) => {
                      const paid = row.paidPayment;
                      const d = drafts[row.employeeId] ?? {
                        bonus: "0",
                        otherDeduction: "0",
                        advanceAdjusted: "0",
                      };
                      const net = paid
                        ? round2(paid.netPaid)
                        : computeRowNet(row);
                      const isChecked = selectedIds.includes(row.employeeId);

                      return (
                        <TableRow key={row.employeeId}>
                          <TableCell>
                            {!paid && (
                              <input
                                type="checkbox"
                                checked={isChecked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedIds((prev) => [
                                      ...prev,
                                      row.employeeId,
                                    ]);
                                  } else {
                                    setSelectedIds((prev) =>
                                      prev.filter(
                                        (id) => id !== row.employeeId,
                                      ),
                                    );
                                  }
                                }}
                                aria-label={`${row.name} নির্বাচন`}
                              />
                            )}
                          </TableCell>
                          <TableCell>
                            <Link
                              href={`/employees/${row.employeeId}`}
                              className="font-medium hover:underline"
                            >
                              {row.name}
                            </Link>
                            <p className="text-xs text-muted-foreground">
                              {row.designation ?? "কর্মচারী"}
                            </p>
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-sm whitespace-nowrap">
                            {formatBDT(row.basic)}
                          </TableCell>
                          <TableCell className="text-center text-xs whitespace-nowrap">
                            <span className="text-emerald-700 dark:text-emerald-400">
                              উ:{toBanglaDigits(String(row.presentDays))}
                            </span>{" "}
                            <span className="text-destructive">
                              অ:{toBanglaDigits(String(row.absentDays))}
                            </span>{" "}
                            <span className="text-amber-700 dark:text-amber-400">
                              অর্ধ:{toBanglaDigits(String(row.halfDays))}
                            </span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-sm whitespace-nowrap text-muted-foreground">
                            {formatBDT(row.autoDeduction)}
                          </TableCell>
                          <TableCell className="text-right">
                            {paid ? (
                              <span className="tabular-nums text-sm">
                                {formatBDT(paid.bonus)}
                              </span>
                            ) : (
                              <Input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="1"
                                value={d.bonus}
                                onChange={(e) =>
                                  updateDraft(
                                    row.employeeId,
                                    "bonus",
                                    e.target.value,
                                  )
                                }
                                className="h-8 text-right tabular-nums text-xs"
                                disabled={isPending}
                              />
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {paid ? (
                              <span className="tabular-nums text-sm">
                                {formatBDT(paid.deduction)}
                              </span>
                            ) : (
                              <Input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="1"
                                value={d.otherDeduction}
                                onChange={(e) =>
                                  updateDraft(
                                    row.employeeId,
                                    "otherDeduction",
                                    e.target.value,
                                  )
                                }
                                className="h-8 text-right tabular-nums text-xs"
                                disabled={isPending}
                              />
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {paid ? (
                              <span className="tabular-nums text-sm">
                                {formatBDT(paid.advanceAdjusted)}
                              </span>
                            ) : (
                              <div className="space-y-0.5">
                                <Input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  max={row.outstandingAdvance}
                                  step="1"
                                  value={d.advanceAdjusted}
                                  onChange={(e) =>
                                    updateDraft(
                                      row.employeeId,
                                      "advanceAdjusted",
                                      e.target.value,
                                    )
                                  }
                                  disabled={
                                    isPending ||
                                    toDec(row.outstandingAdvance).lte(0)
                                  }
                                  className="h-8 text-right tabular-nums text-xs"
                                />
                                <p className="text-[10px] text-muted-foreground">
                                  বকেয়া: {formatBDT(row.outstandingAdvance)}
                                </p>
                              </div>
                            )}
                          </TableCell>
                          <TableCell
                            className={
                              net.lt(0)
                                ? "text-right tabular-nums text-sm font-bold text-destructive whitespace-nowrap"
                                : "text-right tabular-nums text-sm font-bold whitespace-nowrap"
                            }
                          >
                            {formatBDT(net)}
                          </TableCell>
                          <TableCell className="text-right">
                            {paid ? (
                              <div className="flex justify-end items-center gap-1">
                                <Badge variant="secondary" className="gap-1">
                                  <CheckCircle2 className="size-3 text-emerald-600" />
                                  পরিশোধিত
                                </Badge>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => triggerSlipPrint(paid)}
                                  title="বেতন স্লিপ প্রিন্ট"
                                >
                                  <Printer className="size-3.5" />
                                </Button>
                                {isOwner && (
                                  <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setCancelTarget(paid);
                                      setCancelReason("");
                                    }}
                                    title="বেতন বাতিল (মালিক)"
                                  >
                                    <Ban className="size-3.5 text-destructive" />
                                  </Button>
                                )}
                              </div>
                            ) : (
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handlePaySingle(row)}
                                disabled={isPending || net.lt(0)}
                              >
                                <Banknote className="mr-1 size-3.5" />
                                বেতন দিন
                              </Button>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* Cancel Salary Dialog (OWNER) */}
        <Dialog
          open={Boolean(cancelTarget)}
          onOpenChange={(open) => {
            if (!open) setCancelTarget(null);
          }}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>বেতন পরিশোধ বাতিল করুন</DialogTitle>
              <DialogDescription>
                {cancelTarget
                  ? `${cancelTarget.employeeName} (${formatYearMonthBn(cancelTarget.month)}) — ${formatBDT(cancelTarget.netPaid)} বাতিল করলে অ্যাকাউন্ট ব্যালেন্স এবং সমন্বয়কৃত অগ্রিম পুনরুদ্ধার হবে।`
                  : ""}
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCancelSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sal-cancel-reason">বাতিলের কারণ *</Label>
                <Textarea
                  id="sal-cancel-reason"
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
                <Button
                  type="submit"
                  variant="destructive"
                  disabled={isPending}
                >
                  {isPending && (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  )}
                  নিশ্চিত বাতিল
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {/* Printable A4 Salary Slip */}
      {printingSlip && <SalarySlip slip={printingSlip} shop={shop} printOnly />}
    </div>
  );
}
