import { formatInTimeZone } from "date-fns-tz";
import type { AttendanceStatus } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { writeAuditLog } from "@/lib/services/audit";
import type { SaveDailyAttendanceInput } from "@/lib/validations/employee";

export function ymdToUtcDate(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000Z`);
}

export function utcDateToYmd(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function getDaysInYearMonth(yearMonth: string): number {
  const [yStr, mStr] = yearMonth.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export interface DailyAttendanceEmployeeRow {
  employeeId: string;
  name: string;
  designation: string | null;
  joinDateYmd: string;
  eligibleForDate: boolean;
  status: AttendanceStatus | null;
}

export interface DailyAttendanceSheetData {
  dateYmd: string;
  todayYmd: string;
  isFutureDate: boolean;
  rows: DailyAttendanceEmployeeRow[];
}

export async function getDailyAttendanceSheet(
  dateYmd: string,
): Promise<DailyAttendanceSheetData> {
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");
  const targetDate = ymdToUtcDate(dateYmd);

  const [employees, existing] = await Promise.all([
    db.employee.findMany({
      where: { isActive: true },
      select: { id: true, name: true, designation: true, joinDate: true },
      orderBy: { name: "asc" },
    }),
    db.attendance.findMany({
      where: { date: targetDate },
      select: { employeeId: true, status: true },
    }),
  ]);

  const statusMap = new Map(existing.map((a) => [a.employeeId, a.status]));

  return {
    dateYmd,
    todayYmd,
    isFutureDate: dateYmd > todayYmd,
    rows: employees.map((e) => {
      const joinDateYmd = formatInTimeZone(e.joinDate, DHAKA_TZ, "yyyy-MM-dd");
      return {
        employeeId: e.id,
        name: e.name,
        designation: e.designation,
        joinDateYmd,
        eligibleForDate: dateYmd >= joinDateYmd,
        status: statusMap.get(e.id) ?? null,
      };
    }),
  };
}

export async function saveDailyAttendance(
  input: SaveDailyAttendanceInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ savedCount: number }> {
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");
  if (input.date > todayYmd) {
    throw new Error("ভবিষ্যতের তারিখের হাজিরা দেওয়া যাবে না");
  }

  const targetDate = ymdToUtcDate(input.date);
  const employeeIds = Array.from(
    new Set(input.entries.map((e) => e.employeeId)),
  );

  return prismaClient.$transaction(async (tx) => {
    const employees = await tx.employee.findMany({
      where: { id: { in: employeeIds } },
      select: { id: true, name: true, joinDate: true, isActive: true },
    });
    const empMap = new Map(employees.map((e) => [e.id, e]));

    for (const entry of input.entries) {
      const emp = empMap.get(entry.employeeId);
      if (!emp || !emp.isActive) {
        throw new Error("নির্বাচিত কর্মচারী পাওয়া যায়নি বা নিষ্ক্রিয়");
      }
      const joinDateYmd = formatInTimeZone(
        emp.joinDate,
        DHAKA_TZ,
        "yyyy-MM-dd",
      );
      if (input.date < joinDateYmd) {
        throw new Error(
          `"${emp.name}" এর যোগদানের তারিখ (${joinDateYmd}) এর আগের হাজিরা দেওয়া যাবে না`,
        );
      }

      await tx.attendance.upsert({
        where: {
          employeeId_date: {
            employeeId: emp.id,
            date: targetDate,
          },
        },
        update: { status: entry.status },
        create: {
          employeeId: emp.id,
          date: targetDate,
          status: entry.status,
        },
      });
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "ATTENDANCE_SAVE",
      entity: "Attendance",
      entityId: input.date,
      after: {
        date: input.date,
        count: input.entries.length,
      },
    });

    return { savedCount: input.entries.length };
  });
}

export interface MonthlyAttendanceCounts {
  present: number;
  absent: number;
  halfDay: number;
  leave: number;
  unmarked: number;
  daysInMonth: number;
}

export interface MonthlyAttendanceDayCell {
  day: number;
  ymd: string;
  status: AttendanceStatus | null;
  beforeJoin: boolean;
  isFuture: boolean;
}

export interface EmployeeMonthlyAttendanceData {
  employeeId: string;
  employeeName: string;
  yearMonth: string;
  counts: MonthlyAttendanceCounts;
  days: MonthlyAttendanceDayCell[];
}

export async function getEmployeeMonthlyAttendance(
  employeeId: string,
  yearMonth: string,
): Promise<EmployeeMonthlyAttendanceData | null> {
  const emp = await db.employee.findUnique({
    where: { id: employeeId },
    select: { id: true, name: true, joinDate: true },
  });
  if (!emp) return null;

  const daysInMonth = getDaysInYearMonth(yearMonth);
  const startDate = ymdToUtcDate(`${yearMonth}-01`);
  const endDate = ymdToUtcDate(
    `${yearMonth}-${String(daysInMonth).padStart(2, "0")}`,
  );

  const records = await db.attendance.findMany({
    where: {
      employeeId,
      date: { gte: startDate, lte: endDate },
    },
    select: { date: true, status: true },
  });

  const byYmd = new Map(
    records.map((r) => [utcDateToYmd(r.date), r.status]),
  );

  const joinDateYmd = formatInTimeZone(emp.joinDate, DHAKA_TZ, "yyyy-MM-dd");
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  let present = 0;
  let absent = 0;
  let halfDay = 0;
  let leave = 0;
  let unmarked = 0;

  const days: MonthlyAttendanceDayCell[] = [];
  for (let d = 1; d <= daysInMonth; d++) {
    const ymd = `${yearMonth}-${String(d).padStart(2, "0")}`;
    const status = byYmd.get(ymd) ?? null;
    const beforeJoin = ymd < joinDateYmd;
    const isFuture = ymd > todayYmd;

    if (status === "PRESENT") present++;
    else if (status === "ABSENT") absent++;
    else if (status === "HALF_DAY") halfDay++;
    else if (status === "LEAVE") leave++;
    else if (!beforeJoin && !isFuture) unmarked++;

    days.push({ day: d, ymd, status, beforeJoin, isFuture });
  }

  return {
    employeeId: emp.id,
    employeeName: emp.name,
    yearMonth,
    counts: { present, absent, halfDay, leave, unmarked, daysInMonth },
    days,
  };
}
