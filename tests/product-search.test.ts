import Decimal from "decimal.js";
import { describe, expect, it, vi } from "vitest";
import {
  getHighlightSegments,
  normalizeSearchText,
  rankEntityMatches,
  rankProductMatches,
  scoreProductMatch,
  type SearchableProductFields,
} from "@/lib/search-utils";
import { smartSearchProducts } from "@/lib/services/product-search";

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
  {
    id: "p-ericson-acdc",
    sku: "P-0007",
    barcode: "894123450007",
    name: "Ericson 12W AC-DC Emergency Light",
    nameBn: "এরিকসন ১২W এসি ডিসি লাইট",
    brandName: "Ericson",
    categoryName: "Emergency Light",
    sales30d: 18,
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

  it("matches 'ac dc', 'dc ac', 'এসি ডিসি', and 'ericson 12' to the same AC-DC light first", () => {
    for (const q of ["ac dc", "dc ac", "এসি ডিসি", "ericson 12"]) {
      const results = rankProductMatches(CATALOG, q);
      expect(results.length, `query=${q}`).toBeGreaterThanOrEqual(1);
      expect(results[0]?.id, `query=${q}`).toBe("p-ericson-acdc");
    }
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

  it("ranks non-product entities with multi-word and Bangla/English digit parity", () => {
    const customers = [
      { id: "c1", name: "রহিম ইলেকট্রিক", phone: "01711223344", address: "ঢাকা" },
      { id: "c2", name: "করিম ট্রেডার্স", phone: "01899001122", address: "মিরপুর" },
    ];
    const byBnDigits = rankEntityMatches(
      customers,
      (c) => ({ primary: c.name, code: c.phone, secondary: [c.address] }),
      "০১৭১১",
    );
    expect(byBnDigits[0]?.id).toBe("c1");

    const byMultiWord = rankEntityMatches(
      customers,
      (c) => ({ primary: c.name, code: c.phone, secondary: [c.address] }),
      "মিরপুর করিম",
    );
    expect(byMultiWord[0]?.id).toBe("c2");
  });
});

describe("POS search cost security — server-side field omission for CASHIER", () => {
  function buildMockPrisma() {
    const mockProduct = {
      id: "p-ericson-acdc",
      sku: "P-0007",
      barcode: "894123450007",
      name: "Ericson 12W AC-DC Emergency Light",
      nameBn: "এরিকসন ১২W এসি ডিসি লাইট",
      baseUnitId: "u-piece",
      stockQty: new Decimal(25),
      minStock: new Decimal(5),
      avgCost: new Decimal("180.00"),
      brand: { name: "Ericson" },
      category: { name: "Light" },
      baseUnit: { id: "u-piece", nameBn: "পিস", dimension: "COUNT" },
      productUnits: [
        {
          unitId: "u-piece",
          factor: new Decimal(1),
          salePrice: new Decimal("250.00"),
          purchasePrice: new Decimal("175.00"),
          isDefaultSale: true,
          isDefaultPurchase: false,
          unit: {
            id: "u-piece",
            name: "piece",
            nameBn: "পিস",
            dimension: "COUNT",
            allowFraction: false,
          },
        },
        {
          unitId: "u-box",
          factor: new Decimal(10),
          salePrice: new Decimal("2400.00"),
          purchasePrice: new Decimal("1750.00"),
          isDefaultSale: false,
          isDefaultPurchase: true,
          unit: {
            id: "u-box",
            name: "box",
            nameBn: "বক্স",
            dimension: "PACK",
            allowFraction: false,
          },
        },
      ],
    };

    return {
      product: {
        findMany: vi.fn().mockImplementation(async (args: { select?: Record<string, unknown> }) => {
          // Candidate query vs full detail query
          if (args?.select && "productUnits" in args.select) {
            return [mockProduct];
          }
          return [
            {
              id: mockProduct.id,
              sku: mockProduct.sku,
              barcode: mockProduct.barcode,
              name: mockProduct.name,
              nameBn: mockProduct.nameBn,
              brand: mockProduct.brand,
              category: mockProduct.category,
            },
          ];
        }),
      },
      saleItem: {
        groupBy: vi.fn().mockResolvedValue([]),
      },
      setting: {
        findFirst: vi
          .fn()
          .mockResolvedValue({ defaultSaleUnitMode: "DEFAULT_UNIT" }),
      },
      $queryRaw: vi.fn().mockResolvedValue([
        {
          id: mockProduct.id,
          sku: mockProduct.sku,
          barcode: mockProduct.barcode,
          name: mockProduct.name,
          nameBn: mockProduct.nameBn,
          brandName: mockProduct.brand.name,
          categoryName: mockProduct.category.name,
        },
      ]),
    };
  }

  it("omits ALL cost/avgCost/margin/purchasePrice fields for CASHIER in POS search", async () => {
    const mockDb = buildMockPrisma();
    const results = await smartSearchProducts("ac dc", {
      mode: "pos",
      actorRole: "CASHIER",
      prismaClient: mockDb as never,
    });

    expect(results).toHaveLength(1);
    const json = JSON.stringify(results);
    expect(json).not.toContain("avgCost");
    expect(json).not.toContain("defaultUnitCost");
    expect(json).not.toContain("defaultUnitMarginPct");
    expect(json).not.toContain("purchasePrice");
    expect(json.toLowerCase()).not.toContain("cost");
    expect(json.toLowerCase()).not.toContain("margin");
  });

  it("includes defaultUnitCost and defaultUnitMarginPct for OWNER and MANAGER in POS search", async () => {
    const mockDb = buildMockPrisma();
    for (const role of ["OWNER", "MANAGER"] as const) {
      const results = await smartSearchProducts("এসি ডিসি", {
        mode: "pos",
        actorRole: role,
        prismaClient: mockDb as never,
      });
      expect(results).toHaveLength(1);
      expect(results[0]?.avgCost).toBe("180.00");
      expect(results[0]?.defaultUnitCost).toBe("180.00");
      // (250 - 180) / 180 * 100 = 38.9%
      expect(results[0]?.defaultUnitMarginPct).toBe("38.9");
    }
  });
});
