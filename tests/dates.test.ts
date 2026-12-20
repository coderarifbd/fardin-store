import { describe, expect, it } from "vitest";
import {
  dayRange,
  dhakaNow,
  formatDateBn,
  monthRange,
  yearRange,
} from "@/lib/dates";

describe("date helpers (Asia/Dhaka)", () => {
  it("returns current Date from dhakaNow", () => {
    const now = dhakaNow();
    expect(now).toBeInstanceOf(Date);
    expect(Math.abs(now.getTime() - Date.now())).toBeLessThan(5000);
  });

  it("counts 23:30 Dhaka time as that same Dhaka day", () => {
    // 2026-06-15 23:30:00+06:00 === 2026-06-15T17:30:00.000Z
    const lateNightDhaka = new Date("2026-06-15T23:30:00+06:00");
    const range = dayRange(lateNightDhaka);
    const sameDayRange = dayRange("2026-06-15");

    expect(range.start.toISOString()).toBe("2026-06-14T18:00:00.000Z");
    expect(range.end.toISOString()).toBe("2026-06-15T17:59:59.999Z");
    expect(range.start.getTime()).toBe(sameDayRange.start.getTime());
    expect(range.end.getTime()).toBe(sameDayRange.end.getTime());
    expect(lateNightDhaka.getTime()).toBeGreaterThanOrEqual(range.start.getTime());
    expect(lateNightDhaka.getTime()).toBeLessThanOrEqual(range.end.getTime());

    // 2026-06-16 00:30:00+06:00 === 2026-06-15T18:30:00.000Z (still June 15 in UTC, but June 16 in Dhaka)
    const afterMidnightDhaka = new Date("2026-06-16T00:30:00+06:00");
    expect(afterMidnightDhaka.getTime()).toBeGreaterThan(range.end.getTime());
    const nextDayRange = dayRange(afterMidnightDhaka);
    expect(nextDayRange.start.toISOString()).toBe("2026-06-15T18:00:00.000Z");
    expect(nextDayRange.end.toISOString()).toBe("2026-06-16T17:59:59.999Z");
  });

  it("computes monthRange in Asia/Dhaka including leap years", () => {
    const feb2024 = monthRange(2024, 2);
    expect(feb2024.start.toISOString()).toBe("2024-01-31T18:00:00.000Z");
    expect(feb2024.end.toISOString()).toBe("2024-02-29T17:59:59.999Z");

    const feb2026 = monthRange(2026, 2);
    expect(feb2026.start.toISOString()).toBe("2026-01-31T18:00:00.000Z");
    expect(feb2026.end.toISOString()).toBe("2026-02-28T17:59:59.999Z");
  });

  it("computes yearRange in Asia/Dhaka", () => {
    const y2026 = yearRange(2026);
    expect(y2026.start.toISOString()).toBe("2025-12-31T18:00:00.000Z");
    expect(y2026.end.toISOString()).toBe("2026-12-31T17:59:59.999Z");
  });

  it("formats dates in Bangla using Asia/Dhaka timezone", () => {
    // 2026-06-15T18:30:00Z is 2026-06-16 00:30 in Dhaka
    expect(formatDateBn(new Date("2026-06-15T18:30:00Z"))).toBe("১৬ জুন ২০২৬");
    expect(formatDateBn("2026-06-15")).toBe("১৫ জুন ২০২৬");
    expect(
      formatDateBn(new Date("2026-06-15T23:30:00+06:00"), { withTime: true }),
    ).toBe("১৫ জুন ২০২৬, ২৩:৩০");
  });
});
