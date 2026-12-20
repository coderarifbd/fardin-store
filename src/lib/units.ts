import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { toDec } from "@/lib/money";
import { standardFactor } from "@/lib/units-core";

export * from "@/lib/units-core";

export async function getFactor(
  productId: string,
  unitId: string,
): Promise<Decimal> {
  const [product, productUnit, unit] = await Promise.all([
    db.product.findUnique({
      where: { id: productId },
      include: { baseUnit: true },
    }),
    db.productUnit.findUnique({
      where: {
        productId_unitId: { productId, unitId },
      },
    }),
    db.unit.findUnique({
      where: { id: unitId },
    }),
  ]);

  if (!product) {
    throw new Error("পণ্য পাওয়া যায়নি");
  }
  if (!unit) {
    throw new Error("ইউনিট পাওয়া যায়নি");
  }

  if (productUnit) {
    return toDec(productUnit.factor);
  }

  if (unit.id === product.baseUnitId) {
    return new Decimal(1);
  }

  if (
    unit.isStandard &&
    product.baseUnit.isStandard &&
    unit.dimension === product.baseUnit.dimension
  ) {
    return standardFactor(unit, product.baseUnit);
  }

  throw new Error("এই পণ্যের জন্য নির্বাচিত ইউনিটের রূপান্তর মান নির্ধারিত নেই");
}
