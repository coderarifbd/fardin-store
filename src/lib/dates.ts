import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { toBanglaDigits } from "@/lib/money";

export const DHAKA_TZ = "Asia/Dhaka";

export interface DateRange {
  start: Date;
  end: Date;
}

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
] as const;

export function dhakaNow(): Date {
  return new Date();
}

export function dayRange(date: Date | string = new Date()): DateRange {
  const ymd =
    typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? date
      : formatInTimeZone(new Date(date), DHAKA_TZ, "yyyy-MM-dd");

  return {
    start: fromZonedTime(`${ymd}T00:00:00.000`, DHAKA_TZ),
    end: fromZonedTime(`${ymd}T23:59:59.999`, DHAKA_TZ),
  };
}

export function monthRange(year: number, month: number): DateRange {
  if (!Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("মাস ১ থেকে ১২ এর মধ্যে হতে হবে");
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  const dd = String(lastDay).padStart(2, "0");

  return {
    start: fromZonedTime(`${year}-${mm}-01T00:00:00.000`, DHAKA_TZ),
    end: fromZonedTime(`${year}-${mm}-${dd}T23:59:59.999`, DHAKA_TZ),
  };
}

export function yearRange(year: number): DateRange {
  return {
    start: fromZonedTime(`${year}-01-01T00:00:00.000`, DHAKA_TZ),
    end: fromZonedTime(`${year}-12-31T23:59:59.999`, DHAKA_TZ),
  };
}

/**
 * Computes a 12-month financial year starting on `startMonth` (1-12) of `startYear`.
 * When startMonth = 1, this matches Jan 1 – Dec 31 of startYear.
 * When startMonth = 7, e.g. 2026 => Jul 1, 2026 – Jun 30, 2027.
 */
export function fiscalYearRange(
  startYear: number,
  startMonth: number = 1,
): DateRange {
  const m =
    Number.isInteger(startMonth) && startMonth >= 1 && startMonth <= 12
      ? startMonth
      : 1;
  if (m === 1) {
    return yearRange(startYear);
  }
  const startMm = String(m).padStart(2, "0");
  const endYear = startYear + 1;
  const endMonth = m - 1;
  const endMm = String(endMonth).padStart(2, "0");
  const lastDay = new Date(Date.UTC(endYear, endMonth, 0)).getUTCDate();
  const endDd = String(lastDay).padStart(2, "0");

  return {
    start: fromZonedTime(`${startYear}-${startMm}-01T00:00:00.000`, DHAKA_TZ),
    end: fromZonedTime(`${endYear}-${endMm}-${endDd}T23:59:59.999`, DHAKA_TZ),
  };
}

const BANGLA_MONTHS_SHORT = [
  "জানু",
  "ফেব্রু",
  "মার্চ",
  "এপ্রি",
  "মে",
  "জুন",
  "জুলা",
  "আগ",
  "সেপ্টে",
  "অক্টো",
  "নভে",
  "ডিসে",
] as const;

export function formatShortDateBn(date: Date | string): string {
  const d =
    typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? fromZonedTime(`${date}T12:00:00.000`, DHAKA_TZ)
      : new Date(date);

  const day = Number(formatInTimeZone(d, DHAKA_TZ, "d"));
  const monthIdx = Number(formatInTimeZone(d, DHAKA_TZ, "M")) - 1;
  return `${toBanglaDigits(String(day))} ${BANGLA_MONTHS_SHORT[monthIdx]}`;
}

export function formatDateBn(
  date: Date | string,
  options?: { withTime?: boolean },
): string {
  const d =
    typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? fromZonedTime(`${date}T00:00:00.000`, DHAKA_TZ)
      : new Date(date);

  const day = Number(formatInTimeZone(d, DHAKA_TZ, "d"));
  const monthIdx = Number(formatInTimeZone(d, DHAKA_TZ, "M")) - 1;
  const year = formatInTimeZone(d, DHAKA_TZ, "yyyy");
  const base = `${toBanglaDigits(String(day))} ${BANGLA_MONTHS[monthIdx]} ${toBanglaDigits(year)}`;

  if (options?.withTime) {
    const time = formatInTimeZone(d, DHAKA_TZ, "HH:mm");
    return `${base}, ${toBanglaDigits(time)}`;
  }

  return base;
}
