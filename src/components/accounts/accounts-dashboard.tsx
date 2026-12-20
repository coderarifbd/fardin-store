"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  Eye,
  Landmark,
  Loader2,
  Pencil,
  Plus,
  Power,
  Scale,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import {
  checkBalanceIntegrityAction,
  createAccountAction,
  recordOwnerCapitalAction,
  toggleAccountActiveAction,
  transferBetweenAccountsAction,
  updateAccountAction,
} from "@/actions/accounts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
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
import type { AccountType } from "@/generated/prisma/client";
import { ACCOUNT_TYPE_LABELS_BN } from "@/lib/account-labels";
import { add, formatBDT, round2, toBanglaDigits, toDec } from "@/lib/money";
import type {
  AccountCardSummary,
  BalanceIntegrityResult,
  BalanceMismatchItem,
} from "@/lib/services/accounts";

function AccountTypeIcon({ type }: { type: AccountType }) {
  if (type === "CASH") return <Banknote className="size-4 text-emerald-600" />;
  if (type === "MOBILE_BANKING")
    return <Smartphone className="size-4 text-pink-600" />;
  return <Building2 className="size-4 text-blue-600" />;
}

interface AccountsDashboardProps {
  accounts: AccountCardSummary[];
  isOwner: boolean;
  todayYmd: string;
}

export function AccountsDashboard({
  accounts,
  isOwner,
  todayYmd,
}: AccountsDashboardProps) {
  const router = useRouter();
  const [showInactive, setShowInactive] = useState(false);
  const [isPending, startTransition] = useTransition();

  // Create/Edit account dialog
  const [accountDialogOpen, setAccountDialogOpen] = useState(false);
  const [editingAccount, setEditingAccount] =
    useState<AccountCardSummary | null>(null);
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<AccountType>("CASH");
  const [accOpening, setAccOpening] = useState("0");

  // Transfer dialog
  const activeAccounts = accounts.filter((a) => a.isActive);
  const [transferOpen, setTransferOpen] = useState(false);
  const [fromId, setFromId] = useState(activeAccounts[0]?.id ?? "");
  const [toId, setToId] = useState(activeAccounts[1]?.id ?? "");
  const [transferAmount, setTransferAmount] = useState("");
  const [transferFee, setTransferFee] = useState("0");
  const [transferDate, setTransferDate] = useState(todayYmd);
  const [transferNote, setTransferNote] = useState("");

  // Owner capital dialog
  const [capitalOpen, setCapitalOpen] = useState(false);
  const [capitalType, setCapitalType] = useState<
    "OWNER_INVEST" | "OWNER_WITHDRAW"
  >("OWNER_INVEST");
  const [capitalAccountId, setCapitalAccountId] = useState(
    activeAccounts[0]?.id ?? "",
  );
  const [capitalAmount, setCapitalAmount] = useState("");
  const [capitalDate, setCapitalDate] = useState(todayYmd);
  const [capitalNote, setCapitalNote] = useState("");

  // Integrity check dialog (OWNER)
  const [integrityOpen, setIntegrityOpen] = useState(false);
  const [integrityResult, setIntegrityResult] =
    useState<BalanceIntegrityResult | null>(null);
  const [isCheckingIntegrity, startIntegrity] = useTransition();

  const visibleAccounts = showInactive ? accounts : activeAccounts;

  let grandBalance = new Decimal(0);
  let grandTodayIn = new Decimal(0);
  let grandTodayOut = new Decimal(0);
  for (const a of activeAccounts) {
    grandBalance = add(grandBalance, a.balance);
    grandTodayIn = add(grandTodayIn, a.todayIn);
    grandTodayOut = add(grandTodayOut, a.todayOut);
  }

  const openCreateDialog = () => {
    setEditingAccount(null);
    setAccName("");
    setAccType("CASH");
    setAccOpening("0");
    setAccountDialogOpen(true);
  };

  const openEditDialog = (acc: AccountCardSummary) => {
    setEditingAccount(acc);
    setAccName(acc.name);
    setAccType(acc.type);
    setAccOpening(acc.openingBalance);
    setAccountDialogOpen(true);
  };

  const openTransferDialog = () => {
    setFromId(activeAccounts[0]?.id ?? "");
    setToId(activeAccounts[1]?.id ?? "");
    setTransferAmount("");
    setTransferFee("0");
    setTransferDate(todayYmd);
    setTransferNote("");
    setTransferOpen(true);
  };

  const openCapitalDialog = (type: "OWNER_INVEST" | "OWNER_WITHDRAW") => {
    setCapitalType(type);
    setCapitalAccountId(activeAccounts[0]?.id ?? "");
    setCapitalAmount("");
    setCapitalDate(todayYmd);
    setCapitalNote("");
    setCapitalOpen(true);
  };

  const handleAccountSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = editingAccount
        ? await updateAccountAction({
            id: editingAccount.id,
            name: accName,
            type: accType,
          })
        : await createAccountAction({
            name: accName,
            type: accType,
            openingBalance: accOpening || "0",
          });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        editingAccount
          ? "অ্যাকাউন্ট আপডেট করা হয়েছে"
          : "নতুন অ্যাকাউন্ট তৈরি হয়েছে",
      );
      setAccountDialogOpen(false);
      router.refresh();
    });
  };

  const [confirmDeactivate, setConfirmDeactivate] =
    useState<AccountCardSummary | null>(null);

  const executeToggleActive = (acc: AccountCardSummary) => {
    const nextActive = !acc.isActive;
    startTransition(async () => {
      const res = await toggleAccountActiveAction(acc.id, nextActive);
      setConfirmDeactivate(null);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        nextActive
          ? "অ্যাকাউন্ট সক্রিয় করা হয়েছে"
          : "অ্যাকাউন্ট নিষ্ক্রিয় করা হয়েছে",
      );
      router.refresh();
    });
  };

  const handleToggleActive = (acc: AccountCardSummary) => {
    const nextActive = !acc.isActive;
    if (!nextActive && !round2(acc.balance).isZero()) {
      toast.error("ব্যালেন্স শূন্য না হলে অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না");
      return;
    }
    if (!nextActive) {
      setConfirmDeactivate(acc);
      return;
    }
    executeToggleActive(acc);
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await transferBetweenAccountsAction({
        fromAccountId: fromId,
        toAccountId: toId,
        amount: transferAmount,
        fee: transferFee || "0",
        date: transferDate,
        note: transferNote || undefined,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("টাকা সফলভাবে স্থানান্তর করা হয়েছে");
      setTransferOpen(false);
      router.refresh();
    });
  };

  const handleCapitalSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await recordOwnerCapitalAction({
        accountId: capitalAccountId,
        type: capitalType,
        amount: capitalAmount,
        date: capitalDate,
        note: capitalNote || undefined,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        capitalType === "OWNER_INVEST"
          ? "মালিকের বিনিয়োগ সংরক্ষিত হয়েছে"
          : "মালিকের উত্তোলন সংরক্ষিত হয়েছে",
      );
      setCapitalOpen(false);
      router.refresh();
    });
  };

  const handleIntegrityCheck = () => {
    startIntegrity(async () => {
      const res = await checkBalanceIntegrityAction();
      if (res.error || !res.data) {
        toast.error(res.error ?? "হিসাব মিলিয়ে দেখা যায়নি");
        return;
      }
      setIntegrityResult(res.data);
      setIntegrityOpen(true);
    });
  };

  const inactiveCount = accounts.length - activeAccounts.length;

  const renderMismatchTable = (title: string, rows: BalanceMismatchItem[]) => {
    if (rows.length === 0) return null;
    return (
      <div className="space-y-1.5">
        <p className="text-sm font-semibold text-destructive">{title}</p>
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>নাম</TableHead>
                <TableHead className="text-right">ক্যাশড ব্যালেন্স</TableHead>
                <TableHead className="text-right">প্রকৃত হিসাব</TableHead>
                <TableHead className="text-right">পার্থক্য</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{r.name}</TableCell>
                  <TableCell className="text-right tabular-nums text-sm">
                    {formatBDT(r.cachedBalance)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm">
                    {formatBDT(r.expectedBalance)}
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-sm font-bold text-destructive">
                    {formatBDT(r.diff)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    );
  };

  const selectedFromAcc = activeAccounts.find((a) => a.id === fromId);
  const selectedToAcc = activeAccounts.find((a) => a.id === toId);
  const selectedCapitalAcc = activeAccounts.find(
    (a) => a.id === capitalAccountId,
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">অ্যাকাউন্ট</h1>
          <p className="text-sm text-muted-foreground">
            ক্যাশ, মোবাইল ব্যাংকিং ও ব্যাংক অ্যাকাউন্টের হিসাব
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={openTransferDialog}
            disabled={activeAccounts.length < 2}
          >
            <ArrowLeftRight className="mr-1.5 size-4" />
            টাকা স্থানান্তর
          </Button>

          {isOwner && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={() => openCapitalDialog("OWNER_INVEST")}
                disabled={activeAccounts.length === 0}
              >
                <ArrowDownLeft className="mr-1.5 size-4 text-emerald-600" />
                মালিকের বিনিয়োগ
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => openCapitalDialog("OWNER_WITHDRAW")}
                disabled={activeAccounts.length === 0}
              >
                <ArrowUpRight className="mr-1.5 size-4 text-destructive" />
                মালিকের উত্তোলন
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleIntegrityCheck}
                disabled={isCheckingIntegrity}
              >
                {isCheckingIntegrity ? (
                  <Loader2 className="mr-1.5 size-4 animate-spin" />
                ) : (
                  <Scale className="mr-1.5 size-4" />
                )}
                হিসাব মিলিয়ে দেখুন
              </Button>
            </>
          )}

          <Button type="button" onClick={openCreateDialog}>
            <Plus className="mr-1.5 size-4" />
            নতুন অ্যাকাউন্ট
          </Button>
        </div>
      </div>

      {/* Totals Strip */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>মোট নগদ ও ব্যাংক ব্যালেন্স</CardDescription>
            <CardTitle className="tabular-nums text-2xl">
              {formatBDT(grandBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>আজকের মোট জমা (IN)</CardDescription>
            <CardTitle className="tabular-nums text-2xl text-emerald-700 dark:text-emerald-400">
              {formatBDT(grandTodayIn)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>আজকের মোট খরচ/প্রদান (OUT)</CardDescription>
            <CardTitle className="tabular-nums text-2xl text-destructive">
              {formatBDT(grandTodayOut)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Filter inactive toggle */}
      {inactiveCount > 0 && (
        <div className="flex justify-end">
          <Button
            type="button"
            size="sm"
            variant={showInactive ? "secondary" : "outline"}
            onClick={() => setShowInactive((prev) => !prev)}
          >
            {showInactive
              ? "নিষ্ক্রিয় লুকান"
              : `নিষ্ক্রিয় দেখান (${toBanglaDigits(String(inactiveCount))})`}
          </Button>
        </div>
      )}

      {/* Account Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {visibleAccounts.map((acc) => {
          const bal = toDec(acc.balance);
          return (
            <Card
              key={acc.id}
              className={!acc.isActive ? "opacity-65" : undefined}
            >
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <AccountTypeIcon type={acc.type} />
                    <CardTitle className="truncate text-base">
                      {acc.name}
                    </CardTitle>
                  </div>
                  <Badge variant={acc.isActive ? "secondary" : "outline"}>
                    {ACCOUNT_TYPE_LABELS_BN[acc.type]}
                  </Badge>
                </div>
                <CardDescription className="pt-1">
                  <span
                    className={
                      bal.lt(0)
                        ? "tabular-nums text-2xl font-bold text-destructive"
                        : "tabular-nums text-2xl font-bold text-foreground"
                    }
                  >
                    {formatBDT(bal)}
                  </span>
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2 rounded-md bg-muted/40 p-2 text-xs">
                  <div>
                    <p className="text-muted-foreground">আজকের জমা</p>
                    <p className="tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                      +{formatBDT(acc.todayIn)}
                    </p>
                  </div>
                  <div>
                    <p className="text-muted-foreground">আজকের উত্তোলন</p>
                    <p className="tabular-nums font-semibold text-destructive">
                      −{formatBDT(acc.todayOut)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <LinkButton
                    variant="outline"
                    size="sm"
                    href={`/accounts/${acc.id}`}
                    className="flex-1"
                  >
                    <Eye className="mr-1 size-3.5" />
                    লেনদেন দেখুন
                  </LinkButton>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => openEditDialog(acc)}
                    title="সম্পাদনা"
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    onClick={() => handleToggleActive(acc)}
                    disabled={isPending}
                    title={acc.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                  >
                    <Power
                      className={
                        acc.isActive
                          ? "size-3.5 text-destructive"
                          : "size-3.5 text-emerald-600"
                      }
                    />
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Add / Edit Account Dialog */}
      <Dialog open={accountDialogOpen} onOpenChange={setAccountDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Landmark className="size-4" />
              {editingAccount ? "অ্যাকাউন্ট সম্পাদনা" : "নতুন অ্যাকাউন্ট"}
            </DialogTitle>
            <DialogDescription>
              {editingAccount
                ? "অ্যাকাউন্টের নাম ও ধরন পরিবর্তন করুন"
                : "শুরুর ব্যালেন্স শুধুমাত্র তৈরি করার সময় দেওয়া যাবে"}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAccountSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="acc-name">অ্যাকাউন্টের নাম *</Label>
              <Input
                id="acc-name"
                value={accName}
                onChange={(e) => setAccName(e.target.value)}
                placeholder="যেমন: ইসলামী ব্যাংক, রকেট"
                required
                disabled={isPending}
              />
            </div>

            <div className="space-y-1.5">
              <Label>ধরন *</Label>
              <Select
                value={accType}
                onValueChange={(v) => {
                  if (v === "CASH" || v === "MOBILE_BANKING" || v === "BANK") {
                    setAccType(v);
                  }
                }}
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <span>{ACCOUNT_TYPE_LABELS_BN[accType]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">ক্যাশ</SelectItem>
                  <SelectItem value="MOBILE_BANKING">
                    মোবাইল ব্যাংকিং
                  </SelectItem>
                  <SelectItem value="BANK">ব্যাংক</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {!editingAccount && (
              <div className="space-y-1.5">
                <Label htmlFor="acc-opening">শুরুর ব্যালেন্স (৳)</Label>
                <Input
                  id="acc-opening"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={accOpening}
                  onChange={(e) => setAccOpening(e.target.value)}
                  className="tabular-nums"
                  disabled={isPending}
                />
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAccountDialogOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                সংরক্ষণ করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Transfer Dialog */}
      <Dialog open={transferOpen} onOpenChange={setTransferOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <ArrowLeftRight className="size-4" />
              অ্যাকাউন্টে টাকা স্থানান্তর
            </DialogTitle>
            <DialogDescription>
              যেমন: ক্যাশ → ব্যাংক বা বিকাশ ক্যাশ-আউট। চার্জ থাকলে তা স্বয়ংক্রিয়ভাবে
              &ldquo;ব্যাংক/বিকাশ চার্জ&rdquo; খাতে খরচ হিসেবে যুক্ত হবে।
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleTransferSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>উৎস অ্যাকাউন্ট (থেকে) *</Label>
                <Select
                  value={fromId}
                  onValueChange={(v) => {
                    if (v) setFromId(v);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full">
                    <span className="truncate">
                      {selectedFromAcc ? selectedFromAcc.name : "নির্বাচন করুন"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {activeAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} ({formatBDT(a.balance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label>গন্তব্য অ্যাকাউন্ট (এ) *</Label>
                <Select
                  value={toId}
                  onValueChange={(v) => {
                    if (v) setToId(v);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full">
                    <span className="truncate">
                      {selectedToAcc ? selectedToAcc.name : "নির্বাচন করুন"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {activeAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} ({formatBDT(a.balance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="trf-amount">টাকার পরিমাণ (৳) *</Label>
                <Input
                  id="trf-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={transferAmount}
                  onChange={(e) => setTransferAmount(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trf-fee">চার্জ / ফি (৳, ঐচ্ছিক)</Label>
                <Input
                  id="trf-fee"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  value={transferFee}
                  onChange={(e) => setTransferFee(e.target.value)}
                  className="tabular-nums"
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trf-date">তারিখ *</Label>
              <Input
                id="trf-date"
                type="date"
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                required
                disabled={isPending}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trf-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="trf-note"
                value={transferNote}
                onChange={(e) => setTransferNote(e.target.value)}
                placeholder="যেমন: বিকাশ এজেন্ট ক্যাশ আউট"
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setTransferOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                স্থানান্তর করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Owner Capital Dialog */}
      <Dialog open={capitalOpen} onOpenChange={setCapitalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {capitalType === "OWNER_INVEST"
                ? "মালিকের বিনিয়োগ (Owner Invest)"
                : "মালিকের উত্তোলন (Owner Withdraw)"}
            </DialogTitle>
            <DialogDescription>
              এটি মূলধন লেনদেন — লাভ-ক্ষতি রিপোর্টে আয় বা খরচ হিসেবে গণনা হবে
              না।
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCapitalSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>অ্যাকাউন্ট *</Label>
              <Select
                value={capitalAccountId}
                onValueChange={(v) => {
                  if (v) setCapitalAccountId(v);
                }}
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <span>
                    {selectedCapitalAcc
                      ? `${selectedCapitalAcc.name} (${formatBDT(selectedCapitalAcc.balance)})`
                      : "অ্যাকাউন্ট নির্বাচন করুন"}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {activeAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({formatBDT(a.balance)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="cap-amount">পরিমাণ (৳) *</Label>
                <Input
                  id="cap-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0.01"
                  value={capitalAmount}
                  onChange={(e) => setCapitalAmount(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="cap-date">তারিখ *</Label>
                <Input
                  id="cap-date"
                  type="date"
                  value={capitalDate}
                  onChange={(e) => setCapitalDate(e.target.value)}
                  required
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="cap-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="cap-note"
                value={capitalNote}
                onChange={(e) => setCapitalNote(e.target.value)}
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCapitalOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                সংরক্ষণ করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Balance Integrity Check Dialog (OWNER) */}
      <Dialog open={integrityOpen} onOpenChange={setIntegrityOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Scale className="size-5" />
              হিসাব মিলিয়ে দেখার ফলাফল
            </DialogTitle>
            <DialogDescription>
              সকল অ্যাকাউন্ট, কাস্টমার এবং সাপ্লায়ারের ক্যাশড ব্যালেন্স প্রকৃত
              লেনদেনের যোগফলের সাথে যাচাই করা হয়েছে।
            </DialogDescription>
          </DialogHeader>

          {integrityResult && (
            <div className="max-h-[65vh] space-y-4 overflow-y-auto">
              {integrityResult.totalMismatches === 0 ? (
                <div className="flex items-center gap-3 rounded-lg border border-emerald-300 bg-emerald-50/60 p-4 text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300">
                  <CheckCircle2 className="size-6 shrink-0" />
                  <div>
                    <p className="font-semibold">সব হিসাব শতভাগ মিলেছে!</p>
                    <p className="text-xs">
                      অ্যাকাউন্ট:{" "}
                      {toBanglaDigits(String(integrityResult.accountsChecked))} টি •
                      কাস্টমার:{" "}
                      {toBanglaDigits(String(integrityResult.customersChecked))} টি •
                      সাপ্লায়ার:{" "}
                      {toBanglaDigits(String(integrityResult.suppliersChecked))} টি —
                      কোনো অমিল পাওয়া যায়নি।
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
                    <AlertTriangle className="size-5 shrink-0" />
                    <span>
                      মোট{" "}
                      {toBanglaDigits(String(integrityResult.totalMismatches))}{" "}
                      টি অমিল পাওয়া গেছে!
                    </span>
                  </div>
                  {renderMismatchTable(
                    "অ্যাকাউন্টের অমিল",
                    integrityResult.accountMismatches,
                  )}
                  {renderMismatchTable(
                    "কাস্টমারের অমিল",
                    integrityResult.customerMismatches,
                  )}
                  {renderMismatchTable(
                    "সাপ্লায়ারের অমিল",
                    integrityResult.supplierMismatches,
                  )}
                </div>
              )}
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setIntegrityOpen(false)}
            >
              বন্ধ করুন
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivate(null);
        }}
        title="অ্যাকাউন্ট নিষ্ক্রিয় করবেন?"
        description={`"${confirmDeactivate?.name ?? ""}" নিষ্ক্রিয় করলে নতুন পেমেন্ট বা খরচে এটি নির্বাচন করা যাবে না, তবে পুরানো সব লেনদেন সংরক্ষিত থাকবে।`}
        confirmLabel="নিষ্ক্রিয় করুন"
        loading={isPending}
        onConfirm={() => {
          if (confirmDeactivate) executeToggleActive(confirmDeactivate);
        }}
      />
    </div>
  );
}
