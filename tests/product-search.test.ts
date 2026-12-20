import { describe, expect, it } from "vitest";
import {
  getHighlightSegments,
  normalizeSearchText,
  rankProductMatches,
  scoreProductMatch,
  type SearchableProductFields,
} from "@/lib/search-utils";

const CATALOG: SearchableProductFields[] = [
  {
    id: "p-tania-wire",
    sku: "P-0001",
    barcode: "894123450001",
    name: "Tania 23/76 Zero Wire",
    nameBn: "তানিয়া ২৩/৭৬ জিরো তার",
    brandName: "Tania",
    categoryName: "Wire",
    sales30d: 10,
  },
  {
    id: "p-other-wire",
    sku: "P-0002",
    barcode: "894123450002",
    name: "BRB 23/76 House Wire",
    nameBn: "বিআরবি ২৩/৭৬ তার",
    brandName: "BRB",
    categoryName: "Wire",
    sales30d: 25,
  },
  {
    id: "p-tania-switch",
    sku: "P-0003",
    barcode: null,
    name: "Tania One Way Switch",
    nameBn: "তানিয়া সুইচ",
    brandName: "Tania",
    categoryName: "Switch",
    sales30d: 30,
  },
  {
    id: "p-flashlight",
    sku: "P-0004",
    barcode: "894123450004",
    name: "Superstar LED Flashlight 5W",
    nameBn: "এলইডি ফ্ল্যাশলাইট",
    brandName: "Superstar",
    categoryName: "Torch",
    sales30d: 5,
  },
  {
    id: "p-bulb-top",
    sku: "P-0005",
    barcode: null,
    name: "Superstar LED Bulb 12W",
    nameBn: "এলইডি বাল্ব ১২W",
    brandName: "Superstar",
    categoryName: "Bulb",
    sales30d: 40,
  },
  {
    id: "p-bulb-low",
    sku: "P-0006",
    barcode: null,
    name: "Walton LED Bulb 12W",
    nameBn: "ওয়ালটন এলইডি বাল্ব ১২W",
    brandName: "Walton",
    categoryName: "Bulb",
    sales30d: 2,
  },
];

describe("Smart product search — normalization, multi-word, ranking, fuzzy", () => {
  it("normalizes Bangla & English digits and punctuation equivalently", () => {
    expect(normalizeSearchText("২৩/৭৬ তার")).toBe("23 76 তার");
    expect(normalizeSearchText("23-76   তার")).toBe("23 76 তার");
    expect(normalizeSearchText("23/76")).toBe(normalizeSearchText("২৩/৭৬"));
  });

  it("ranks 'tania 23' with Tania 23/76 first", () => {
    const results = rankProductMatches(CATALOG, "tania 23");
    expect(results.length).toBeGreaterThanOrEqual(1);
    expect(results[0]?.id).toBe("p-tania-wire");
  });

  it("returns the exact same results for '২৩/৭৬' and '23/76'", () => {
    const bnResults = rankProductMatches(CATALOG, "২৩/৭৬").map((r) => r.id);
    const enResults = rankProductMatches(CATALOG, "23/76").map((r) => r.id);
    expect(bnResults).toEqual(enResults);
    expect(bnResults).toContain("p-tania-wire");
    expect(bnResults).toContain("p-other-wire");
  });

  it("matches multi-word queries in any order across fields (e.g. '২৩/৭৬ তার' and 'wire tania')", () => {
    const bnWire = rankProductMatches(CATALOG, "তার ২৩/৭৬").map((r) => r.id);
    expect(bnWire).toContain("p-tania-wire");
    expect(bnWire).toContain("p-other-wire");

    const crossField = rankProductMatches(CATALOG, "wire tania").map(
      (r) => r.id,
    );
    expect(crossField[0]).toBe("p-tania-wire");
  });

  it("supports partial words ('flash' -> Flashlight) and typos ('flashlite' -> Flashlight)", () => {
    const partial = rankProductMatches(CATALOG, "flash");
    expect(partial[0]?.id).toBe("p-flashlight");

    const typo = rankProductMatches(CATALOG, "flashlite");
    expect(typo.length).toBeGreaterThanOrEqual(1);
    expect(typo[0]?.id).toBe("p-flashlight");
  });

  it("ranks exact SKU/barcode first and tie-breaks equal scores by 30-day sales", () => {
    const bySku = rankProductMatches(CATALOG, "P-0004");
    expect(bySku[0]?.id).toBe("p-flashlight");
    expect(scoreProductMatch(CATALOG[3]!, "P-0004")).toBeGreaterThanOrEqual(
      1000,
    );

    const byBarcode = rankProductMatches(CATALOG, "894123450002");
    expect(byBarcode[0]?.id).toBe("p-other-wire");

    // Both LED Bulb 12W items have equal tier score for "led bulb 12w" -> Superstar (40 sales) beats Walton (2 sales)
    const bulbs = rankProductMatches(CATALOG, "led bulb 12w");
    expect(bulbs[0]?.id).toBe("p-bulb-top");
    expect(bulbs[1]?.id).toBe("p-bulb-low");
  });

  it("highlights Bangla digits when queried with English digits", () => {
    const segs = getHighlightSegments("তার ২৩/৭৬ জিরো", "23/76");
    const matchedText = segs
      .filter((s) => s.matched)
      .map((s) => s.text)
      .join("");
    expect(matchedText).toContain("২৩");
    expect(matchedText).toContain("৭৬");
  });
});
