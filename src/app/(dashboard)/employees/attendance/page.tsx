import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { AttendanceView } from "@/components/employees/attendance-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import {
  getDailyAttendanceSheet,
  getEmployeeMonthlyAttendance,
} from "@/lib/services/attendance";

interface AttendancePageProps {
  searchParams: Promise<{
    date?: string;
    employee?: string;
    month?: string;
    tab?: string;
  }>;
}

async function AttendanceContent({ searchParams }: AttendancePageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;
  const now = dhakaNow();
  const todayYmd = formatInTimeZone(now, DHAKA_TZ, "yyyy-MM-dd");
  const curMonth = formatInTimeZone(now, DHAKA_TZ, "yyyy-MM");

  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const ymRegex = /^\d{4}-(0[1-9]|1[0-2])$/;

  const dateYmd =
    sp.date && ymdRegex.test(sp.date) ? sp.date : todayYmd;
  const selectedMonth =
    sp.month && ymRegex.test(sp.month) ? sp.month : curMonth;
  const initialTab = sp.tab === "monthly" ? "monthly" : "daily";

  const [daily, employees] = await Promise.all([
    getDailyAttendanceSheet(dateYmd),
    db.employee.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const selectedEmployeeId =
    sp.employee && employees.some((e) => e.id === sp.employee)
      ? sp.employee
      : (employees[0]?.id ?? "");

  const monthly = selectedEmployeeId
    ? await getEmployeeMonthlyAttendance(selectedEmployeeId, selectedMonth)
    : null;

  return (
    <AttendanceView
      key={`${dateYmd}-${selectedEmployeeId}-${selectedMonth}`}
      daily={daily}
      monthly={monthly}
      employees={employees}
      selectedEmployeeId={selectedEmployeeId}
      selectedMonth={selectedMonth}
      initialTab={initialTab}
    />
  );
}

export default function AttendancePage(props: AttendancePageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <AttendanceContent searchParams={props.searchParams} />
    </Suspense>
  );
}
