"use client";

import type { AttendanceStatus } from "@/generated/prisma/client";
import { ATTENDANCE_STATUS_LABELS_BN } from "@/lib/employee-labels";
import { toBanglaDigits } from "@/lib/money";
import type { EmployeeMonthlyAttendanceData } from "@/lib/services/attendance";
import { cn } from "@/lib/utils";

const STATUS_CELL_STYLE: Record<AttendanceStatus, string> = {
  PRESENT:
    "border-emerald-400 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300",
  ABSENT:
    "border-destructive/60 bg-destructive/10 text-destructive",
  HALF_DAY:
    "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300",
  LEAVE:
    "border-sky-400 bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300",
};

interface MonthlyCalendarGridProps {
  data: EmployeeMonthlyAttendanceData;
}

export function MonthlyCalendarGrid({ data }: MonthlyCalendarGridProps) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <div className="rounded-lg border border-emerald-300 bg-emerald-50/50 p-2.5 text-center dark:bg-emerald-950/20">
          <p className="text-xs text-muted-foreground">উপস্থিত</p>
          <p className="text-lg font-bold text-emerald-700 dark:text-emerald-400">
            {toBanglaDigits(String(data.counts.present))} দিন
          </p>
        </div>
        <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 text-center">
          <p className="text-xs text-muted-foreground">অনুপস্থিত</p>
          <p className="text-lg font-bold text-destructive">
            {toBanglaDigits(String(data.counts.absent))} দিন
          </p>
        </div>
        <div className="rounded-lg border border-amber-300 bg-amber-50/50 p-2.5 text-center dark:bg-amber-950/20">
          <p className="text-xs text-muted-foreground">অর্ধদিবস</p>
          <p className="text-lg font-bold text-amber-700 dark:text-amber-400">
            {toBanglaDigits(String(data.counts.halfDay))} দিন
          </p>
        </div>
        <div className="rounded-lg border border-sky-300 bg-sky-50/50 p-2.5 text-center dark:bg-sky-950/20">
          <p className="text-xs text-muted-foreground">ছুটি</p>
          <p className="text-lg font-bold text-sky-700 dark:text-sky-400">
            {toBanglaDigits(String(data.counts.leave))} দিন
          </p>
        </div>
      </div>

      <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-7">
        {data.days.map((cell) => {
          const style = cell.status
            ? STATUS_CELL_STYLE[cell.status]
            : cell.beforeJoin || cell.isFuture
              ? "border-dashed border-border/60 bg-muted/20 text-muted-foreground/50"
              : "border-border bg-background text-muted-foreground";
          return (
            <div
              key={cell.ymd}
              title={
                cell.status
                  ? `${cell.ymd}: ${ATTENDANCE_STATUS_LABELS_BN[cell.status]}`
                  : cell.beforeJoin
                    ? "যোগদানের আগে"
                    : cell.isFuture
                      ? "ভবিষ্যতের তারিখ"
                      : "হাজিরা অলিপিবদ্ধ"
              }
              className={cn(
                "flex flex-col items-center justify-center rounded-md border p-2 text-center",
                style,
              )}
            >
              <span className="text-sm font-bold">
                {toBanglaDigits(String(cell.day))}
              </span>
              <span className="mt-0.5 truncate text-[10px]">
                {cell.status
                  ? ATTENDANCE_STATUS_LABELS_BN[cell.status]
                  : cell.beforeJoin
                    ? "—"
                    : cell.isFuture
                      ? "—"
                      : "অলিপিবদ্ধ"}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
