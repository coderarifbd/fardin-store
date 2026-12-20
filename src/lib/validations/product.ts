import Decimal from "decimal.js";
import { z } from "zod";

function isValidDecimal(val: string): boolean {
  try {
    const d = new Decimal(val);
    return d.isFinite();
  } catch {
    return false;
  }
}

const positiveDecimalField = z
  .string()
  .trim()
  .min(1, "মান দিন")
  .refine((val) => isValidDecimal(val) && new Decimal(val).gt(0), {
    message: "মান অবশ্যই শূন্যের বেশি হতে হবে",
  });

const nonNegativeDecimalField = z
  .string()
  .trim()
  .refine(
    (val) => val === "" || (isValidDecimal(val) && new Decimal(val).gte(0)),
    {
      message: "সংখ্যা ০ বা তার বেশি হতে হবে",
    },
  );

export const productUnitRowSchema = z.object({
  unitId: z.string().min(1, "ইউনিট নির্বাচন করুন"),
  factor: positiveDecimalField,
  salePrice: nonNegativeDecimalField.optional(),
  purchasePrice: nonNegativeDecimalField.optional(),
  isDefaultSale: z.boolean(),
  isDefaultPurchase: z.boolean(),
});

export const openingStockSchema = z.object({
  qty: positiveDecimalField,
  unitId: z.string().min(1, "শুরুর স্টকের ইউনিট নির্বাচন করুন"),
  costPerUnit: z
    .string()
    .trim()
    .min(1, "প্রতি ইউনিট ক্রয়মূল্য দিন")
    .refine((val) => isValidDecimal(val) && new Decimal(val).gte(0), {
      message: "ক্রয়মূল্য ০ বা তার বেশি হতে হবে",
    }),
});

const baseProductFields = z.object({
  name: z
    .string()
    .trim()
    .min(1, "প্রোডাক্টের ইংরেজি নাম দিন")
    .max(150, "সর্বোচ্চ ১৫০ অক্ষর"),
  nameBn: z
    .string()
    .trim()
    .max(150, "সর্বোচ্চ ১৫০ অক্ষর")
    .optional(),
  sku: z
    .string()
    .trim()
    .min(1, "SKU দিন")
    .max(50, "SKU সর্বোচ্চ ৫০ অক্ষর"),
  barcode: z
    .string()
    .trim()
    .max(80, "বারকোড সর্বোচ্চ ৮০ অক্ষর")
    .optional(),
  categoryId: z.string().min(1, "ক্যাটাগরি নির্বাচন করুন"),
  brandId: z.string().optional(),
  baseUnitId: z.string().min(1, "বেস ইউনিট নির্বাচন করুন"),
  minStock: z
    .string()
    .trim()
    .refine(
      (val) => val === "" || (isValidDecimal(val) && new Decimal(val).gte(0)),
      { message: "সর্বনিম্ন স্টক ০ বা তার বেশি হতে হবে" },
    ),
  units: z
    .array(productUnitRowSchema)
    .min(1, "কমপক্ষে বেস ইউনিট যুক্ত থাকতে হবে"),
});

function refineProductUnits(
  data: {
    baseUnitId: string;
    units: Array<{
      unitId: string;
      factor: string;
      isDefaultSale: boolean;
      isDefaultPurchase: boolean;
    }>;
  },
  ctx: z.RefinementCtx,
) {
  const seen = new Set<string>();
  let hasBase = false;
  let defaultSaleCount = 0;
  let defaultPurchaseCount = 0;

  data.units.forEach((row, index) => {
    if (seen.has(row.unitId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "একই ইউনিট একাধিকবার যোগ করা যাবে না",
        path: ["units", index, "unitId"],
      });
    }
    seen.add(row.unitId);

    if (row.unitId === data.baseUnitId) {
      hasBase = true;
      try {
        if (!new Decimal(row.factor).eq(1)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "বেস ইউনিটের ফ্যাক্টর অবশ্যই ১ হতে হবে",
            path: ["units", index, "factor"],
          });
        }
      } catch {
        // handled by field validator
      }
    }

    if (row.isDefaultSale) defaultSaleCount++;
    if (row.isDefaultPurchase) defaultPurchaseCount++;
  });

  if (!hasBase) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "বেস ইউনিট তালিকায় অবশ্যই থাকতে হবে",
      path: ["units"],
    });
  }

  if (defaultSaleCount !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "ঠিক একটি ডিফল্ট বিক্রয় ইউনিট নির্বাচন করুন",
      path: ["units"],
    });
  }

  if (defaultPurchaseCount !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "ঠিক একটি ডিফল্ট ক্রয় ইউনিট নির্বাচন করুন",
      path: ["units"],
    });
  }
}

export const createProductSchema = baseProductFields
  .extend({
    hasOpeningStock: z.boolean().optional(),
    openingStock: openingStockSchema.optional(),
  })
  .superRefine((data, ctx) => {
    refineProductUnits(data, ctx);
    if (data.hasOpeningStock && !data.openingStock) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "শুরুর স্টকের তথ্য পূরণ করুন",
        path: ["openingStock"],
      });
    }
  });

export const updateProductSchema = baseProductFields
  .extend({
    id: z.string().min(1, "প্রোডাক্ট আইডি পাওয়া যায়নি"),
  })
  .superRefine((data, ctx) => {
    refineProductUnits(data, ctx);
  });

export type ProductUnitRowInput = z.infer<typeof productUnitRowSchema>;
export type OpeningStockInput = z.infer<typeof openingStockSchema>;
export type CreateProductInput = z.infer<typeof createProductSchema>;
export type UpdateProductInput = z.infer<typeof updateProductSchema>;
