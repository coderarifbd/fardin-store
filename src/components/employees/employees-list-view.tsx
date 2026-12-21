"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Banknote,
  CalendarCheck,
  Eye,
  HandCoins,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  UserCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  createEmployeeAction,
  giveEmployeeAdvanceAction,
  toggleEmployeeActiveAction,
  updateEmployeeAction,
} from "@/actions/employees";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import { MobileFilterSheet } from "@/components/ui/mobile-filter-sheet";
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
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
import type {
  EmployeeListItem,
  LinkableUserOption,
} from "@/lib/services/employees";

interface EmployeesListViewProps {
  items: EmployeeListItem[];
  users: LinkableUserOption[];
  accounts: Array<{ id: string; name: string; balance: string }>;
  totalMonthlySalary: string;
  totalOutstandingAdvance: string;
  todayYmd: string;
  showInactive: boolean;
  initialSearch: string;
}

export function EmployeesListView({
  items,
  users,
  accounts,
  totalMonthlySalary,
  totalOutstandingAdvance,
  todayYmd,
  showInactive,
  initialSearch,
}: EmployeesListViewProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [isPending, startTransition] = useTransition();

  // Add/Edit Employee dialog
  const [empDialogOpen, setEmpDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeListItem | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [designation, setDesignation] = useState("");
  const [joinDate, setJoinDate] = useState(todayYmd);
  const [monthlySalary, setMonthlySalary] = useState("");
  const [userId, setUserId] = useState("__NONE__");

  // Give Advance dialog
  const [advDialogOpen, setAdvDialogOpen] = useState(false);
  const [advEmployee, setAdvEmployee] = useState<EmployeeListItem | null>(null);
  const [advAmount, setAdvAmount] = useState("");
  const [advAccountId, setAdvAccountId] = useState(accounts[0]?.id ?? "");
  const [advDate, setAdvDate] = useState(todayYmd);
  const [advNote, setAdvNote] = useState("");

  const buildUrl = (overrides: { q?: string; inactive?: boolean }) => {
    const q = overrides.q ?? initialSearch;
    const inactive = overrides.inactive ?? showInactive;
    const qs = new URLSearchParams();
    if (q.trim()) qs.set("q", q.trim());
    if (inactive) qs.set("inactive", "1");
    const str = qs.toString();
    return str ? `/employees?${str}` : "/employees";
  };

  const openCreate = () => {
    setEditing(null);
    setName("");
    setPhone("");
    setAddress("");
    setDesignation("");
    setJoinDate(todayYmd);
    setMonthlySalary("");
    setUserId("__NONE__");
    setEmpDialogOpen(true);
  };

  const openEdit = (emp: EmployeeListItem) => {
    setEditing(emp);
    setName(emp.name);
    setPhone(emp.phone ?? "");
    setAddress(emp.address ?? "");
    setDesignation(emp.designation ?? "");
    setJoinDate(emp.joinDateYmd);
    setMonthlySalary(emp.monthlySalary);
    setUserId(emp.userId ?? "__NONE__");
    setEmpDialogOpen(true);
  };

  const openAdvance = (emp: EmployeeListItem) => {
    setAdvEmployee(emp);
    setAdvAmount("");
    setAdvAccountId(accounts[0]?.id ?? "");
    setAdvDate(todayYmd);
    setAdvNote("");
    setAdvDialogOpen(true);
  };

  const handleEmployeeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const payload = {
        name,
        phone: phone.trim() || undefined,
        address: address.trim() || undefined,
        designation: designation.trim() || undefined,
        joinDate,
        monthlySalary,
        userId: userId === "__NONE__" ? undefined : userId,
      };
      const res = editing
        ? await updateEmployeeAction({ id: editing.id, ...payload })
        : await createEmployeeAction(payload);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        editing
          ? "কর্মচারীর তথ্য আপডেট হয়েছে"
          : "নতুন কর্মচারী যোগ করা হয়েছে",
      );
      setEmpDialogOpen(false);
      router.refresh();
    });
  };

  const [confirmDeactivate, setConfirmDeactivate] =
    useState<EmployeeListItem | null>(null);

  const executeToggleActive = (emp: EmployeeListItem) => {
    startTransition(async () => {
      const res = await toggleEmployeeActiveAction(emp.id, !emp.isActive);
      setConfirmDeactivate(null);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        !emp.isActive
          ? "কর্মচারী সক্রিয় করা হয়েছে"
          : "কর্মচারী নিষ্ক্রিয় করা হয়েছে",
      );
      router.refresh();
    });
  };

  const handleToggleActive = (emp: EmployeeListItem) => {
    if (emp.isActive) {
      setConfirmDeactivate(emp);
      return;
    }
    executeToggleActive(emp);
  };

  const handleAdvanceSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!advEmployee) return;
    startTransition(async () => {
      const res = await giveEmployeeAdvanceAction({
        employeeId: advEmployee.id,
        accountId: advAccountId,
        amount: advAmount,
        date: advDate,
        note: advNote.trim() || undefined,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(`"${advEmployee.name}" কে অগ্রিম প্রদান করা হয়েছে`);
      setAdvDialogOpen(false);
      router.refresh();
    });
  };

  const availableUsers = users.filter(
    (u) => !u.linkedEmployeeId || u.linkedEmployeeId === editing?.id,
  );
  const selectedUserObj = availableUsers.find((u) => u.id === userId);
  const selectedAdvAccount = accounts.find((a) => a.id === advAccountId);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">কর্মচারী</h1>
          <p className="text-sm text-muted-foreground">
            কর্মচারী তালিকা, হাজিরা, অগ্রিম ও মাসিক বেতন ব্যবস্থাপনা
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-2 md:flex">
            <LinkButton variant="outline" href="/employees/attendance">
              <CalendarCheck className="mr-1.5 size-4" />
              হাজিরা
            </LinkButton>
            <LinkButton variant="outline" href="/employees/salary">
              <Banknote className="mr-1.5 size-4" />
              বেতন শিট
            </LinkButton>
          </div>

          <div className="md:hidden">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-11"
                    aria-label="অন্যান্য অপশন"
                  />
                }
              >
                <MoreHorizontal className="size-5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem
                  nativeButton={false}
                  render={<Link href="/employees/attendance" />}
                >
                  <CalendarCheck className="mr-2 size-4" />
                  হাজিরা
                </DropdownMenuItem>
                <DropdownMenuItem
                  nativeButton={false}
                  render={<Link href="/employees/salary" />}
                >
                  <Banknote className="mr-2 size-4" />
                  বেতন শিট
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <Button type="button" onClick={openCreate} className="h-11 md:h-9">
            <Plus className="mr-1.5 size-4" />
            নতুন কর্মচারী
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              কর্মচারী সংখ্যা
            </CardDescription>
            <CardTitle className="whitespace-nowrap text-lg font-bold sm:text-2xl">
              {toBanglaDigits(String(items.filter((i) => i.isActive).length))} জন
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              মাসিক বেতন
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold sm:text-2xl">
              {formatBDT(totalMonthlySalary)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="col-span-2 sm:col-span-1">
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              মোট বকেয়া অগ্রিম
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold text-amber-700 sm:text-2xl dark:text-amber-400">
              {formatBDT(totalOutstandingAdvance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Search & Filter */}
      <div className="flex items-center gap-2">
        <SearchInput
          value={searchInput}
          onValueChange={setSearchInput}
          onDebouncedChange={(next) => {
            router.replace(buildUrl({ q: next }));
          }}
          placeholder="নাম বা ফোন…"
          containerClassName="flex-1 md:max-w-md"
        />

        <MobileFilterSheet
          activeCount={showInactive ? 1 : 0}
          title="কর্মচারী ফিল্টার"
          onReset={() => router.push(buildUrl({ inactive: false }))}
        >
          <Button
            type="button"
            className="h-11 w-full md:h-9 md:w-auto"
            variant={showInactive ? "secondary" : "outline"}
            onClick={() => router.push(buildUrl({ inactive: !showInactive }))}
          >
            {showInactive ? "নিষ্ক্রিয় লুকান" : "নিষ্ক্রিয় দেখান"}
          </Button>
        </MobileFilterSheet>
      </div>

      {/* Table / Mobile Cards */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <UserCheck className="size-4" />
            কর্মচারী তালিকা ({toBanglaDigits(String(items.length))} জন)
          </CardTitle>
        </CardHeader>
        <CardContent>
          {items.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground px-4">
              {initialSearch.trim()
                ? `কোনো ফলাফল নেই — “${initialSearch.trim()}”`
                : "কোনো কর্মচারী পাওয়া যায়নি। “নতুন কর্মচারী” বাটনে ক্লিক করে যোগ করুন।"}
            </div>
          ) : (
            <>
              {/* Mobile Stacked Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {items.map((emp) => {
                  const hasAdv = toDec(emp.outstandingAdvance).gt(0);
                  return (
                    <div
                      key={emp.id}
                      className="rounded-lg border bg-card p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/employees/${emp.id}`}
                            className="block break-words text-sm font-semibold hover:underline"
                          >
                            <HighlightedText
                              text={emp.name}
                              query={initialSearch}
                            />
                          </Link>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {emp.designation ?? "পদবি নেই"}
                            {emp.phone && (
                              <>
                                {" · "}
                                <span className="tabular-nums">
                                  <HighlightedText
                                    text={emp.phone}
                                    query={initialSearch}
                                  />
                                </span>
                              </>
                            )}
                          </p>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-10 shrink-0 -mr-1.5 -mt-1"
                                aria-label="অ্যাকশন"
                              />
                            }
                          >
                            <MoreHorizontal className="size-5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            {emp.isActive && (
                              <DropdownMenuItem
                                onClick={() => openAdvance(emp)}
                              >
                                <HandCoins className="mr-2 size-4" />
                                অগ্রিম দিন
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              nativeButton={false}
                              render={<Link href={`/employees/${emp.id}`} />}
                            >
                              <Eye className="mr-2 size-4" />
                              বিস্তারিত
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => openEdit(emp)}>
                              <Pencil className="mr-2 size-4" />
                              সম্পাদনা
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              onClick={() => handleToggleActive(emp)}
                              disabled={isPending}
                            >
                              <Power
                                className={
                                  emp.isActive
                                    ? "mr-2 size-4 text-destructive"
                                    : "mr-2 size-4 text-emerald-600"
                                }
                              />
                              {emp.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={emp.isActive ? "secondary" : "outline"}
                            className="text-[10px]"
                          >
                            {emp.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                          </Badge>
                          {hasAdv && (
                            <span className="whitespace-nowrap font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                              অগ্রিম: {formatBDT(emp.outstandingAdvance)}
                            </span>
                          )}
                        </div>
                        <span className="whitespace-nowrap text-sm font-bold tabular-nums">
                          {formatBDT(emp.monthlySalary)}
                        </span>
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
                      <TableHead>নাম ও পদবি</TableHead>
                      <TableHead>ফোন</TableHead>
                      <TableHead>যোগদান</TableHead>
                      <TableHead className="text-right">মাসিক বেতন</TableHead>
                      <TableHead className="text-right">বকেয়া অগ্রিম</TableHead>
                      <TableHead>স্ট্যাটাস</TableHead>
                      <TableHead className="text-right">অ্যাকশন</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((emp) => {
                      const hasAdv = toDec(emp.outstandingAdvance).gt(0);
                      return (
                        <TableRow key={emp.id}>
                          <TableCell>
                            <Link
                              href={`/employees/${emp.id}`}
                              className="font-medium hover:underline"
                            >
                              <HighlightedText
                                text={emp.name}
                                query={initialSearch}
                              />
                            </Link>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                              <span>{emp.designation ?? "—"}</span>
                              {emp.userName && (
                                <Badge variant="outline" className="text-[10px]">
                                  ইউজার: {emp.userName}
                                </Badge>
                              )}
                            </div>
                          </TableCell>
                          <TableCell className="tabular-nums text-xs sm:text-sm">
                            {emp.phone ? (
                              <HighlightedText
                                text={emp.phone}
                                query={initialSearch}
                              />
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                            {formatDateBn(emp.joinDate)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-sm whitespace-nowrap">
                            {formatBDT(emp.monthlySalary)}
                          </TableCell>
                          <TableCell
                            className={
                              hasAdv
                                ? "text-right tabular-nums text-sm font-semibold text-amber-700 dark:text-amber-400 whitespace-nowrap"
                                : "text-right tabular-nums text-sm text-muted-foreground whitespace-nowrap"
                            }
                          >
                            {formatBDT(emp.outstandingAdvance)}
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={emp.isActive ? "secondary" : "outline"}
                            >
                              {emp.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {emp.isActive && (
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => openAdvance(emp)}
                                  title="অগ্রিম দিন"
                                >
                                  <HandCoins className="mr-1 size-3.5" />
                                  অগ্রিম
                                </Button>
                              )}
                              <LinkButton
                                variant="outline"
                                size="sm"
                                href={`/employees/${emp.id}`}
                                title="বিস্তারিত"
                              >
                                <Eye className="size-3.5" />
                              </LinkButton>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => openEdit(emp)}
                                title="সম্পাদনা"
                              >
                                <Pencil className="size-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleToggleActive(emp)}
                                disabled={isPending}
                                title={
                                  emp.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"
                                }
                              >
                                <Power
                                  className={
                                    emp.isActive
                                      ? "size-3.5 text-destructive"
                                      : "size-3.5 text-emerald-600"
                                  }
                                />
                              </Button>
                            </div>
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

      {/* Add / Edit Employee Dialog */}
      <Dialog open={empDialogOpen} onOpenChange={setEmpDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? "কর্মচারীর তথ্য সম্পাদনা" : "নতুন কর্মচারী যোগ করুন"}
            </DialogTitle>
            <DialogDescription>
              ইউজার অ্যাকাউন্ট লিংক করলে ওই কর্মচারী /me পাতায় নিজের হাজিরা ও
              বেতন স্লিপ দেখতে পারবেন।
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleEmployeeSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-name">নাম *</Label>
                <Input
                  id="emp-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  disabled={isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-phone">ফোন নম্বর</Label>
                <Input
                  id="emp-phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017XXXXXXXX"
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-desig">পদবি</Label>
                <Input
                  id="emp-desig"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="যেমন: সেলসম্যান, ম্যানেজার, হেল্পার"
                  disabled={isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="emp-salary">মাসিক বেতন (৳) *</Label>
                <Input
                  id="emp-salary"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="1"
                  value={monthlySalary}
                  onChange={(e) => setMonthlySalary(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="emp-join">যোগদানের তারিখ *</Label>
                <Input
                  id="emp-join"
                  type="date"
                  value={joinDate}
                  onChange={(e) => setJoinDate(e.target.value)}
                  required
                  disabled={isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label>ইউজার অ্যাকাউন্ট (ঐচ্ছিক)</Label>
                <Select
                  value={userId}
                  onValueChange={(v) => {
                    if (v) setUserId(v);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger className="w-full">
                    <span className="truncate">
                      {selectedUserObj
                        ? `${selectedUserObj.name} (${selectedUserObj.phone})`
                        : "কোনো ইউজার লিংক নেই"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__NONE__">
                      কোনো ইউজার লিংক নেই
                    </SelectItem>
                    {availableUsers.map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        {u.name} ({u.phone})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="emp-address">ঠিকানা</Label>
              <Textarea
                id="emp-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEmpDialogOpen(false)}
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

      {/* Give Advance Dialog */}
      <Dialog open={advDialogOpen} onOpenChange={setAdvDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HandCoins className="size-4" />
              অগ্রিম প্রদান (Advance)
            </DialogTitle>
            <DialogDescription>
              {advEmployee
                ? `${advEmployee.name} • বর্তমান বকেয়া অগ্রিম: ${formatBDT(advEmployee.outstandingAdvance)}`
                : ""}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleAdvanceSubmit} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="adv-amount">টাকার পরিমাণ (৳) *</Label>
                <Input
                  id="adv-amount"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="1"
                  value={advAmount}
                  onChange={(e) => setAdvAmount(e.target.value)}
                  className="tabular-nums"
                  required
                  disabled={isPending}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="adv-date">তারিখ *</Label>
                <Input
                  id="adv-date"
                  type="date"
                  value={advDate}
                  onChange={(e) => setAdvDate(e.target.value)}
                  required
                  disabled={isPending}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>অ্যাকাউন্ট *</Label>
              <Select
                value={advAccountId}
                onValueChange={(v) => {
                  if (v) setAdvAccountId(v);
                }}
                disabled={isPending}
              >
                <SelectTrigger className="w-full">
                  <span>
                    {selectedAdvAccount
                      ? `${selectedAdvAccount.name} (${formatBDT(selectedAdvAccount.balance)})`
                      : "অ্যাকাউন্ট নির্বাচন করুন"}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name} ({formatBDT(a.balance)})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="adv-note">নোট (ঐচ্ছিক)</Label>
              <Textarea
                id="adv-note"
                value={advNote}
                onChange={(e) => setAdvNote(e.target.value)}
                placeholder="যেমন: পারিবারিক প্রয়োজনে অগ্রিম"
                rows={2}
                disabled={isPending}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAdvDialogOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                অগ্রিম প্রদান করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivate(null);
        }}
        title="কর্মচারী নিষ্ক্রিয় করবেন?"
        description={`"${confirmDeactivate?.name ?? ""}" নিষ্ক্রিয় করলে দৈনিক হাজিরা ও নতুন বেতন শিটে দেখাবে না, তবে পূর্বের বেতন ও অগ্রিমের হিসাব সংরক্ষিত থাকবে।`}
        confirmLabel="নিষ্ক্রিয় করুন"
        loading={isPending}
        onConfirm={() => {
          if (confirmDeactivate) executeToggleActive(confirmDeactivate);
        }}
      />
    </div>
  );
}
