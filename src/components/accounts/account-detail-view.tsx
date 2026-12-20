"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  Calendar,
  ExternalLink,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";
import { cancelPaymentAction } from "@/actions/payments";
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
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { ACCOUNT_TYPE_LABELS_BN } from "@/lib/account-labels";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toDec } from "@/lib/money";
import type {
  AccountDetailData,
  AccountLedgerRow,
} from "@/lib/services/accounts";

interface AccountDetailViewProps {
  account: AccountDetailData;
  fromYmd: string;
  toYmd: string;
}

export function AccountDetailView({
  account,
  fromYmd,
  toYmd,
}: AccountDetailViewProps) {
  const router = useRouter();
  const [from, setFrom] = useState(fromYmd);
  const [to, setTo] = useState(toYmd);

  const [cancelTarget, setCancelTarget] = useState<AccountLedgerRow | null>(
    null,
  );
  const [cancelReason, setCancelReason] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleRangeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    router.push(`/accounts/${account.id}?${qs.toString()}`);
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
      toast.success("পেমেন্ট বাতিল করা হয়েছে এবং সকল ব্যালেন্স সমন্বয় হয়েছে");
      setCancelTarget(null);
      setCancelReason("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/accounts"
            aria-label="অ্যাকাউন্ট তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {account.name}
              </h1>
              <Badge variant="secondary">
                {ACCOUNT_TYPE_LABELS_BN[account.type]}
              </Badge>
              {!account.isActive && <Badge variant="outline">নিষ্ক্রিয়</Badge>}
            </div>
            <p className="text-sm text-muted-foreground">
              বর্তমান মোট ব্যালেন্স:{" "}
              <span className="tabular-nums font-semibold text-foreground">
                {formatBDT(account.balance)}
              </span>
            </p>
          </div>
        </div>

        <form
          onSubmit={handleRangeSubmit}
          className="flex flex-wrap items-center gap-2"
        >
          <Calendar className="size-4 text-muted-foreground" />
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-36"
          />
          <span className="text-xs text-muted-foreground">থেকে</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-36"
          />
          <Button type="submit" size="sm" variant="secondary">
            দেখুন
          </Button>
        </form>
      </div>

      {/* Period Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>শুরুর ব্যালেন্স</CardDescription>
            <CardTitle className="tabular-nums text-lg">
              {formatBDT(account.rangeOpeningBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>মোট জমা (IN)</CardDescription>
            <CardTitle className="tabular-nums text-lg text-emerald-700 dark:text-emerald-400">
              +{formatBDT(account.rangeTotalIn)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>মোট প্রদান (OUT)</CardDescription>
            <CardTitle className="tabular-nums text-lg text-destructive">
              −{formatBDT(account.rangeTotalOut)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>সমাপনী ব্যালেন্স</CardDescription>
            <CardTitle className="tabular-nums text-lg">
              {formatBDT(account.rangeClosingBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Ledger Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">লেনদেনের বিবরণী</CardTitle>
          <CardDescription>
            {formatDateBn(fromYmd)} থেকে {formatDateBn(toYmd)} পর্যন্ত
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>তারিখ ও সময়</TableHead>
                  <TableHead>খাত</TableHead>
                  <TableHead>পার্টি</TableHead>
                  <TableHead>রেফারেন্স</TableHead>
                  <TableHead className="text-right">জমা (IN)</TableHead>
                  <TableHead className="text-right">প্রদান (OUT)</TableHead>
                  <TableHead className="text-right">ব্যালেন্স</TableHead>
                  <TableHead className="text-right">অ্যাকশন</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {/* Opening Balance Line */}
                <TableRow className="bg-muted/30 font-medium">
                  <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                    {formatDateBn(fromYmd)}
                  </TableCell>
                  <TableCell colSpan={3}>শুরুর ব্যালেন্স (Opening)</TableCell>
                  <TableCell className="text-right tabular-nums">—</TableCell>
                  <TableCell className="text-right tabular-nums">—</TableCell>
                  <TableCell className="text-right tabular-nums font-semibold">
                    {formatBDT(account.rangeOpeningBalance)}
                  </TableCell>
                  <TableCell />
                </TableRow>

                {account.rows.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      এই সময়ের মধ্যে কোনো লেনদেন নেই
                    </TableCell>
                  </TableRow>
                ) : (
                  account.rows.map((row) => {
                    const hasIn = toDec(row.inAmount).gt(0);
                    const hasOut = toDec(row.outAmount).gt(0);
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                          {formatDateBn(row.date, { withTime: true })}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant="outline">
                              {row.categoryLabelBn}
                            </Badge>
                            {row.status === "CANCELLED" && (
                              <Badge variant="destructive">বাতিল</Badge>
                            )}
                          </div>
                          {row.note && (
                            <p className="mt-0.5 max-w-xs truncate text-xs text-muted-foreground">
                              {row.note}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          {row.partyHref && row.partyName ? (
                            <Link
                              href={row.partyHref}
                              className="hover:underline"
                            >
                              {row.partyName}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                          {row.refHref && row.refLabel ? (
                            <Link
                              href={row.refHref}
                              className="inline-flex items-center gap-1 tabular-nums text-primary hover:underline"
                            >
                              {row.refLabel}
                              <ExternalLink className="size-3" />
                            </Link>
                          ) : row.refLabel ? (
                            <span className="tabular-nums text-muted-foreground">
                              {row.refLabel}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm whitespace-nowrap text-emerald-700 dark:text-emerald-400">
                          {hasIn ? formatBDT(row.inAmount) : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm whitespace-nowrap text-destructive">
                          {hasOut ? formatBDT(row.outAmount) : "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-semibold whitespace-nowrap">
                          {formatBDT(row.runningBalance)}
                        </TableCell>
                        <TableCell className="text-right">
                          {row.canCancelPayment && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setCancelTarget(row);
                                setCancelReason("");
                              }}
                              title="পেমেন্ট বাতিল করুন"
                            >
                              <Ban className="mr-1 size-3.5 text-destructive" />
                              বাতিল
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={4} className="text-right font-bold">
                    মোট (নির্বাচিত সময়):
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                    {formatBDT(account.rangeTotalIn)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-bold text-destructive">
                    {formatBDT(account.rangeTotalOut)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-bold">
                    {formatBDT(account.rangeClosingBalance)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Cancel Payment Dialog */}
      <Dialog
        open={Boolean(cancelTarget)}
        onOpenChange={(open) => {
          if (!open) setCancelTarget(null);
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>পেমেন্ট বাতিল করুন</DialogTitle>
            <DialogDescription>
              {cancelTarget
                ? `${cancelTarget.categoryLabelBn} (${formatBDT(cancelTarget.amount)}) বাতিল করলে রিভার্স লেনদেন যুক্ত হবে এবং অ্যাকাউন্ট, পার্টি ও মেমোর বাকি পুনরুদ্ধার হবে।`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCancelSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="acc-cancel-reason">বাতিলের কারণ *</Label>
              <Textarea
                id="acc-cancel-reason"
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
