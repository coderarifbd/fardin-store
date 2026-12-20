"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  CalendarCheck,
  CheckCheck,
  Loader2,
  Save,
} from "lucide-react";
import { toast } from "sonner";
import { saveDailyAttendanceAction } from "@/actions/employees";
import { MonthlyCalendarGrid } from "@/components/employees/monthly-calendar-grid";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LinkButton } from "@/components/ui/link-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { AttendanceStatus } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import {
  ATTENDANCE_STATUS_LABELS_BN,
  formatYearMonthBn,
} from "@/lib/employee-labels";
import type {
  DailyAttendanceSheetData,
  EmployeeMonthlyAttendanceData,
} from "@/lib/services/attendance";

const STATUS_OPTIONS: readonly AttendanceStatus[] = [
  "PRESENT",
  "ABSENT",
  "HALF_DAY",
  "LEAVE",
];

interface AttendanceViewProps {
  daily: DailyAttendanceSheetData;
  monthly: EmployeeMonthlyAttendanceData | null;
  employees: Array<{ id: string; name: string }>;
  selectedEmployeeId: string;
  selectedMonth: string;
  initialTab: "daily" | "monthly";
}

export function AttendanceView({
  daily,
  monthly,
  employees,
  selectedEmployeeId,
  selectedMonth,
  initialTab,
}: AttendanceViewProps) {
  const router = useRouter();
  const [dateInput, setDateInput] = useState(daily.dateYmd);
  const [monthInput, setMonthInput] = useState(selectedMonth);
  const [empInput, setEmpInput] = useState(selectedEmployeeId);

  const [statuses, setStatuses] = useState<
    Record<string, AttendanceStatus | null>
  >(() => {
    const initial: Record<string, AttendanceStatus | null> = {};
    for (const r of daily.rows) {
      initial[r.employeeId] = r.status;
    }
    return initial;
  });

  const [isPending, startTransition] = useTransition();

  const handleDateChange = (nextDate: string) => {
    setDateInput(nextDate);
    if (!nextDate) return;
    const qs = new URLSearchParams();
    qs.set("date", nextDate);
    qs.set("tab", "daily");
    if (empInput) qs.set("employee", empInput);
    if (monthInput) qs.set("month", monthInput);
    router.push(`/employees/attendance?${qs.toString()}`);
  };

  const handleMonthlyFilter = (nextEmp: string, nextMonth: string) => {
    setEmpInput(nextEmp);
    setMonthInput(nextMonth);
    const qs = new URLSearchParams();
    qs.set("date", dateInput);
    qs.set("tab", "monthly");
    if (nextEmp) qs.set("employee", nextEmp);
    if (nextMonth) qs.set("month", nextMonth);
    router.push(`/employees/attendance?${qs.toString()}`);
  };

  const markAllPresent = () => {
    const next: Record<string, AttendanceStatus | null> = { ...statuses };
    for (const r of daily.rows) {
      if (r.eligibleForDate) {
        next[r.employeeId] = "PRESENT";
      }
    }
    setStatuses(next);
  };

  const handleSaveDaily = () => {
    if (daily.isFutureDate) {
      toast.error("ভবিষ্যতের তারিখের হাজিরা দেওয়া যাবে না");
      return;
    }

    const entries: Array<{ employeeId: string; status: AttendanceStatus }> = [];
    for (const r of daily.rows) {
      if (!r.eligibleForDate) continue;
      const st = statuses[r.employeeId];
      if (st) {
        entries.push({ employeeId: r.employeeId, status: st });
      }
    }

    if (entries.length === 0) {
      toast.error("কমপক্ষে একজন কর্মচারীর হাজিরা নির্বাচন করুন");
      return;
    }

    startTransition(async () => {
      const res = await saveDailyAttendanceAction({
        date: daily.dateYmd,
        entries,
      });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("দৈনিক হাজিরা সফলভাবে সংরক্ষিত হয়েছে");
      router.refresh();
    });
  };

  const selectedEmpName =
    employees.find((e) => e.id === empInput)?.name ?? "কর্মচারী নির্বাচন করুন";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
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
            <h1 className="text-2xl font-bold tracking-tight">হাজিরা</h1>
            <p className="text-sm text-muted-foreground">
              দৈনিক হাজিরা শিট ও কর্মচারীভিত্তিক মাসিক ক্যালেন্ডার
            </p>
          </div>
        </div>
      </div>

      <Tabs defaultValue={initialTab} className="space-y-4">
        <TabsList>
          <TabsTrigger value="daily">দৈনিক হাজিরা শিট</TabsTrigger>
          <TabsTrigger value="monthly">মাসিক ক্যালেন্ডার</TabsTrigger>
        </TabsList>

        <TabsContent value="daily" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="flex items-center gap-2 text-base">
                  <CalendarCheck className="size-4" />
                  {formatDateBn(daily.dateYmd)} — দৈনিক হাজিরা
                </CardTitle>
                <CardDescription>
                  ভবিষ্যতের তারিখ বা যোগদানের তারিখের আগে হাজিরা দেওয়া যাবে না
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1.5">
                  <Calendar className="size-4 text-muted-foreground" />
                  <Input
                    type="date"
                    value={dateInput}
                    max={daily.todayYmd}
                    onChange={(e) => handleDateChange(e.target.value)}
                    className="w-40"
                  />
                </div>
                <Button
                  type="button"
                  variant="outline"
                  onClick={markAllPresent}
                  disabled={daily.isFutureDate || isPending}
                >
                  <CheckCheck className="mr-1.5 size-4" />
                  সবাই উপস্থিত
                </Button>
                <Button
                  type="button"
                  onClick={handleSaveDaily}
                  disabled={daily.isFutureDate || isPending}
                >
                  {isPending ? (
                    <Loader2 className="mr-1.5 size-4 animate-spin" />
                  ) : (
                    <Save className="mr-1.5 size-4" />
                  )}
                  সব সংরক্ষণ করুন
                </Button>
              </div>
            </CardHeader>

            <CardContent className="space-y-2.5">
              {daily.isFutureDate ? (
                <p className="py-8 text-center text-sm text-destructive">
                  ভবিষ্যতের তারিখের হাজিরা দেওয়া যাবে না। আজ বা আগের তারিখ
                  নির্বাচন করুন।
                </p>
              ) : daily.rows.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  কোনো সক্রিয় কর্মচারী নেই।
                </p>
              ) : (
                daily.rows.map((row) => {
                  const currentStatus = statuses[row.employeeId] ?? null;
                  return (
                    <div
                      key={row.employeeId}
                      className="flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div>
                        <p className="font-medium">{row.name}</p>
                        <p className="text-xs text-muted-foreground">
                          {row.designation ?? "কর্মচারী"} • যোগদান:{" "}
                          {formatDateBn(row.joinDateYmd)}
                        </p>
                      </div>

                      {!row.eligibleForDate ? (
                        <span className="text-xs text-muted-foreground">
                          এই তারিখে এখনো যোগদান করেননি
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {STATUS_OPTIONS.map((st) => {
                            const active = currentStatus === st;
                            const activeVariant =
                              st === "ABSENT"
                                ? "destructive"
                                : active
                                  ? "default"
                                  : "outline";
                            return (
                              <Button
                                key={st}
                                type="button"
                                size="sm"
                                variant={active ? activeVariant : "outline"}
                                onClick={() =>
                                  setStatuses((prev) => ({
                                    ...prev,
                                    [row.employeeId]: st,
                                  }))
                                }
                                disabled={isPending}
                              >
                                {ATTENDANCE_STATUS_LABELS_BN[st]}
                              </Button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="monthly" className="space-y-4">
          <Card>
            <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <CardTitle className="text-base">
                  {monthly
                    ? `${monthly.employeeName} — ${formatYearMonthBn(monthly.yearMonth)}`
                    : "মাসিক হাজিরা ক্যালেন্ডার"}
                </CardTitle>
                <CardDescription>
                  কর্মচারী ও মাস নির্বাচন করে পূর্ণ মাসের হাজিরা দেখুন
                </CardDescription>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Select
                  value={empInput}
                  onValueChange={(v) => {
                    if (v) handleMonthlyFilter(v, monthInput);
                  }}
                >
                  <SelectTrigger className="w-48">
                    <span className="truncate">{selectedEmpName}</span>
                  </SelectTrigger>
                  <SelectContent>
                    {employees.map((e) => (
                      <SelectItem key={e.id} value={e.id}>
                        {e.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Input
                  type="month"
                  value={monthInput}
                  onChange={(e) => {
                    if (e.target.value) {
                      handleMonthlyFilter(empInput, e.target.value);
                    }
                  }}
                  className="w-40"
                />
              </div>
            </CardHeader>

            <CardContent>
              {monthly ? (
                <MonthlyCalendarGrid data={monthly} />
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  কোনো কর্মচারী নির্বাচন করুন
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
