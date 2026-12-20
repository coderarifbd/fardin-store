import { describe, expect, it } from "vitest";
import {
  add,
  div,
  formatBDT,
  formatBDTBn,
  isZero,
  mul,
  round2,
  sub,
  sum,
  toDec,
} from "@/lib/money";

describe("money helpers", () => {
  it("handles exact decimal math without JS float errors (0.1 + 0.2)", () => {
    expect(add(0.1, 0.2).toString()).toBe("0.3");
    expect(sub(0.3, 0.1).toString()).toBe("0.2");
    expect(mul(19.99, 3).toString()).toBe("59.97");
    expect(div(100, 4).toString()).toBe("25");
  });

  it("rounds to 2 decimal places using ROUND_HALF_UP", () => {
    expect(round2("10.005").toFixed(2)).toBe("10.01");
    expect(round2("10.004").toFixed(2)).toBe("10.00");
    expect(round2("123.455").toFixed(2)).toBe("123.46");
    expect(round2("-10.005").toFixed(2)).toBe("-10.01");
  });

  it("sums arrays and checks isZero", () => {
    expect(sum([]).toString()).toBe("0");
    expect(sum([0.1, 0.2, "0.3", toDec(0.4)]).toString()).toBe("1");
    expect(isZero(0)).toBe(true);
    expect(isZero("0.00")).toBe(true);
    expect(isZero("0.01")).toBe(false);
  });

  it("throws on division by zero", () => {
    expect(() => div(10, 0)).toThrow();
  });

  it("formats BDT with Indian digit grouping", () => {
    expect(formatBDT(0)).toBe("৳ 0.00");
    expect(formatBDT(999.5)).toBe("৳ 999.50");
    expect(formatBDT(1000)).toBe("৳ 1,000.00");
    expect(formatBDT(12345)).toBe("৳ 12,345.00");
    expect(formatBDT(123456)).toBe("৳ 1,23,456.00");
    expect(formatBDT("12345678.9")).toBe("৳ 1,23,45,678.90");
    expect(formatBDT(-123456)).toBe("-৳ 1,23,456.00");
    expect(formatBDT(-0.001)).toBe("৳ 0.00");
  });

  it("formats BDT with Bangla digits", () => {
    expect(formatBDTBn(123456)).toBe("৳ ১,২৩,৪৫৬.০০");
    expect(formatBDTBn("12345678.95")).toBe("৳ ১,২৩,৪৫,৬৭৮.৯৫");
    expect(formatBDTBn(-500)).toBe("-৳ ৫০০.০০");
  });
});
