import { describe, expect, it, vi } from "vitest";
import type { db } from "@/lib/db";
import {
  computeOpeningStock,
  createProduct,
  resolveProductUnits,
  type UnitMeta,
} from "@/lib/services/product";
import { formatStock, standardFactor } from "@/lib/units";

const meter: UnitMeta = {
  id: "u-meter",
  name: "meter",
  nameBn: "মিটার",
  symbol: "m",
  dimension: "LENGTH",
  toStandard: "1",
  isStandard: true,
  allowFraction: true,
};

const foot: UnitMeta = {
  id: "u-foot",
  name: "foot",
  nameBn: "ফুট",
  symbol: "ft",
  dimension: "LENGTH",
  toStandard: "0.3048",
  isStandard: true,
  allowFraction: true,
};

const yard: UnitMeta = {
  id: "u-yard",
  name: "yard",
  nameBn: "গজ",
  symbol: "yd",
  dimension: "LENGTH",
  toStandard: "0.9144",
  isStandard: true,
  allowFraction: true,
};

const coil: UnitMeta = {
  id: "u-coil",
  name: "coil",
  nameBn: "কয়েল",
  symbol: "coil",
  dimension: "PACK",
  toStandard: "1",
  isStandard: false,
  allowFraction: false,
};

const piece: UnitMeta = {
  id: "u-piece",
  name: "piece",
  nameBn: "পিস",
  symbol: "pcs",
  dimension: "COUNT",
  toStandard: "1",
  isStandard: true,
  allowFraction: false,
};

describe("product opening stock, yard base conversions & formatStock", () => {
  it("computes standard factors on a গজ base and a মিটার base", () => {
    expect(standardFactor(meter, yard).toFixed(5)).toBe("1.09361");
    expect(standardFactor(foot, yard).toFixed(5)).toBe("0.33333");
    expect(standardFactor(yard, meter).toString()).toBe("0.9144");
  });

  it("computes opening stock 3 কয়েল (factor 100) at 1800/coil as 300 গজ and avgCost 18 per গজ", () => {
    const result = computeOpeningStock({
      qty: 3,
      unit: coil,
      factor: 100,
      costPerUnit: 1800,
    });

    expect(result.qtyBase.toString()).toBe("300");
    expect(result.costPerBase.toFixed(2)).toBe("18.00");
  });

  it("formats 285 গজ with 100 গজ coil as ২ কয়েল + ৮৫ গজ", () => {
    const wireUnits = [
      { factor: 100, unit: { nameBn: "কয়েল", dimension: "PACK" } },
      { factor: 1, unit: { nameBn: "গজ", dimension: "LENGTH" } },
    ];
    expect(formatStock(285, wireUnits)).toBe("২ কয়েল + ৮৫ গজ");
  });

  it("rejects fractional opening stock on non-fraction units (piece)", () => {
    expect(() =>
      computeOpeningStock({
        qty: 2.5,
        unit: piece,
        factor: 1,
        costPerUnit: 100,
      }),
    ).toThrow();
  });

  it("rejects incompatible non-PACK unit dimensions on a product", () => {
    const unitsMap = new Map<string, UnitMeta>([
      [yard.id, yard],
      [piece.id, piece],
    ]);

    expect(() =>
      resolveProductUnits(
        yard,
        [
          {
            unitId: yard.id,
            factor: "1",
            isDefaultSale: true,
            isDefaultPurchase: true,
          },
          {
            unitId: piece.id,
            factor: "1",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
        ],
        unitsMap,
      ),
    ).toThrow();
  });

  it("createProduct with 3 কয়েল (factor 100) at 1800/coil stores stockQty 300 গজ, avgCost 18/গজ, and OPENING movement", async () => {
    const productCreate = vi.fn().mockResolvedValue({
      id: "prod-1",
      sku: "P-0001",
      name: "1.5 RM Wire",
      nameBn: "১.৫ আরএম তার",
      baseUnitId: yard.id,
    });
    const productUnitCreateMany = vi.fn().mockResolvedValue({ count: 4 });
    const stockMovementCreate = vi.fn().mockResolvedValue({ id: "sm-1" });
    const auditLogCreate = vi.fn().mockResolvedValue({ id: "al-1" });

    const mockTx = {
      product: { create: productCreate },
      productUnit: { createMany: productUnitCreateMany },
      stockMovement: { create: stockMovementCreate },
      auditLog: { create: auditLogCreate },
    };

    const mockPrisma = {
      product: {
        findUnique: vi.fn().mockResolvedValue(null),
      },
      unit: {
        findMany: vi.fn().mockResolvedValue([yard, meter, foot, coil]),
      },
      $transaction: vi.fn(async (cb: (tx: typeof mockTx) => Promise<unknown>) =>
        cb(mockTx),
      ),
    } as unknown as typeof db;

    const created = await createProduct(
      {
        name: "1.5 RM Wire",
        nameBn: "১.৫ আরএম তার",
        sku: "P-0001",
        barcode: "",
        categoryId: "cat-1",
        brandId: "brand-1",
        baseUnitId: yard.id,
        minStock: "50",
        units: [
          {
            unitId: yard.id,
            factor: "1",
            salePrice: "22",
            purchasePrice: "18",
            isDefaultSale: true,
            isDefaultPurchase: false,
          },
          {
            unitId: meter.id,
            factor: "1.093613",
            salePrice: "",
            purchasePrice: "",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
          {
            unitId: foot.id,
            factor: "0.333333",
            salePrice: "",
            purchasePrice: "",
            isDefaultSale: false,
            isDefaultPurchase: false,
          },
          {
            unitId: coil.id,
            factor: "100",
            salePrice: "2050",
            purchasePrice: "1800",
            isDefaultSale: false,
            isDefaultPurchase: true,
          },
        ],
        hasOpeningStock: true,
        openingStock: {
          qty: "3",
          unitId: coil.id,
          costPerUnit: "1800",
        },
      },
      "owner-1",
      mockPrisma,
    );

    expect(created.stockQty).toBe("300");
    expect(created.avgCost).toBe("18.00");

    expect(productCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        sku: "P-0001",
        baseUnitId: yard.id,
        stockQty: "300.000",
        avgCost: "18.00",
      }),
    });

    expect(stockMovementCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        productId: "prod-1",
        type: "OPENING",
        qtyBase: "300.000",
        costPerBase: "18.00",
        balanceAfter: "300.000",
        createdById: "owner-1",
      }),
    });

    expect(productUnitCreateMany).toHaveBeenCalledWith({
      data: expect.arrayContaining([
        expect.objectContaining({
          unitId: yard.id,
          factor: "1.000000",
          salePrice: "22.00",
          isDefaultSale: true,
        }),
        expect.objectContaining({
          unitId: meter.id,
          factor: "1.093613",
        }),
        expect.objectContaining({
          unitId: foot.id,
          factor: "0.333333",
        }),
        expect.objectContaining({
          unitId: coil.id,
          factor: "100.000000",
          salePrice: "2050.00",
          purchasePrice: "1800.00",
          isDefaultPurchase: true,
        }),
      ]),
    });

    expect(auditLogCreate).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: "owner-1",
        action: "PRODUCT_CREATE",
        entity: "Product",
        entityId: "prod-1",
      }),
    });
  });
});
