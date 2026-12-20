import type { AttendanceStatus } from "@/generated/prisma/client";
import { toBanglaDigits } from "@/lib/money";

export const ATTENDANCE_STATUS_LABELS_BN: Record<AttendanceStatus, string> = {
  PRESENT: "উপস্থিত",
  ABSENT: "অনুপস্থিত",
  HALF_DAY: "অর্ধদিবস",
  LEAVE: "ছুটি",
};

const BANGLA_MONTHS = [
  "জানুয়ারি",
  "ফেব্রুয়ারি",
  "মার্চ",
  "এপ্রিল",
  "মে",
  "জুন",
  "জুলাই",
  "আগস্ট",
  "সেপ্টেম্বর",
  "অক্টোবর",
  "নভেম্বর",
  "ডিসেম্বর",
];

export function formatYearMonthBn(ym: string): string {
  const [yStr, mStr] = ym.split("-");
  const monthIdx = Number(mStr) - 1;
  const monthName = BANGLA_MONTHS[monthIdx] ?? mStr;
  return `${monthName} ${toBanglaDigits(yStr)}`;
}
