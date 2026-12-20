import { describe, expect, it } from "vitest";
import {
  formatStock,
  fromBase,
  standardFactor,
  toBase,
  validateQty,
} from "@/lib/units";

const meter = {
  id: "u-meter",
  name: "meter",
  nameBn: "মিটার",
  dimension: "LENGTH",
  toStandard: "1",
  isStandard: true,
  allowFraction: true,
};

const foot = {
  id: "u-foot",
  name: "foot",
  nameBn: "ফুট",
  dimension: "LENGTH",
  toStandard: "0.3048",
  isStandard: true,
  allowFraction: true,
};

const yard = {
  id: "u-yard",
  name: "yard",
  nameBn: "গজ",
  dimension: "LENGTH",
  toStandard: "0.9144",
  isStandard: true,
  allowFraction: true,
};

const piece = {
  id: "u-piece",
  name: "piece",
  nameBn: "পিস",
  dimension: "COUNT",
  toStandard: "1",
  isStandard: true,
  allowFraction: false,
};

describe("unit helpers", () => {
  it("computes standard factors between LENGTH units", () => {
    expect(standardFactor(yard, meter).toString()).toBe("0.9144");
    expect(standardFactor(meter, foot).toString()).toBe("3.28084");
    expect(standardFactor(foot, meter).toString()).toBe("0.3048");
    expect(standardFactor(meter, meter).toString()).toBe("1");
  });

  it("rejects standard conversion across different dimensions", () => {
    expect(() => standardFactor(piece, meter)).toThrow();
  });

  it("converts quantities to and from base units accurately", () => {
    // 15 yard = 13.716 m
    const yardToMeter = standardFactor(yard, meter);
    expect(toBase(15, yardToMeter).toString()).toBe("13.716");
    expect(fromBase("13.716", yardToMeter).toString()).toBe("15");

    // 1 coil of 90 m = 90 m
    expect(toBase(1, 90).toString()).toBe("90");
    expect(fromBase(90, 90).toString()).toBe("1");

    // 2.5 yard = 2.286 m
    expect(toBase(2.5, yardToMeter).toString()).toBe("2.286");
  });

  it("validates quantities and rejects fractions when allowFraction is false", () => {
    expect(validateQty(5, piece).toString()).toBe("5");
    expect(() => validateQty(1.5, piece)).toThrow();
    expect(() => validateQty(0, piece)).toThrow();
    expect(() => validateQty(-2, meter)).toThrow();
    expect(validateQty(2.5, yard).toString()).toBe("2.5");
  });

  it("formats stock with largest pack unit first and remainder in base unit", () => {
    const wireUnits = [
      { factor: 90, unit: { nameBn: "কয়েল", dimension: "PACK" } },
      { factor: 1, unit: { nameBn: "মিটার", dimension: "LENGTH" } },
    ];

    expect(formatStock(215, wireUnits)).toBe("২ কয়েল + ৩৫ মিটার");
    expect(formatStock(180, wireUnits)).toBe("২ কয়েল");
    expect(formatStock(35, wireUnits)).toBe("৩৫ মিটার");
    expect(formatStock(0, wireUnits)).toBe("০ মিটার");
    expect(formatStock(13.716, wireUnits)).toBe("১৩.৭১৬ মিটার");
  });
});
