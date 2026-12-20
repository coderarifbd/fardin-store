import Decimal from "decimal.js";
import { z } from "zod";

export const UNIT_DIMENSIONS = ["LENGTH", "COUNT", "WEIGHT", "PACK"] as const;

const positiveDecimalString = z
  .string()
  .trim()
  .min(1, "মান দিন")
  .refine((val) => {
    try {
      const d = new Decimal(val);
      return d.isFinite() && d.gt(0);
    } catch {
      return false;
    }
  }, "মান অবশ্যই শূন্যের বেশি সংখ্যা হতে হবে");

export const unitSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "ইংরেজি নাম দিন")
    .max(50, "সর্বোচ্চ ৫০ অক্ষর"),
  nameBn: z
    .string()
    .trim()
    .min(1, "বাংলা নাম দিন")
    .max(50, "সর্বোচ্চ ৫০ অক্ষর"),
  symbol: z
    .string()
    .trim()
    .min(1, "প্রতীক দিন")
    .max(20, "সর্বোচ্চ ২০ অক্ষর"),
  dimension: z.enum(UNIT_DIMENSIONS, {
    message: "সঠিক মাত্রা নির্বাচন করুন",
  }),
  toStandard: positiveDecimalString,
  isStandard: z.boolean(),
  allowFraction: z.boolean(),
});

export const updateUnitSchema = unitSchema.extend({
  id: z.string().min(1, "ইউনিট আইডি পাওয়া যায়নি"),
});

export const categorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "ক্যাটাগরির নাম দিন")
    .max(100, "সর্বোচ্চ ১০০ অক্ষর"),
  parentId: z.string().trim().optional().nullable(),
});

export const updateCategorySchema = categorySchema.extend({
  id: z.string().min(1, "ক্যাটাগরি আইডি পাওয়া যায়নি"),
});

export const brandSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "ব্র্যান্ডের নাম দিন")
    .max(100, "সর্বোচ্চ ১০০ অক্ষর"),
});

export const updateBrandSchema = brandSchema.extend({
  id: z.string().min(1, "ব্র্যান্ড আইডি পাওয়া যায়নি"),
});

export type UnitInput = z.infer<typeof unitSchema>;
export type UpdateUnitInput = z.infer<typeof updateUnitSchema>;
export type CategoryInput = z.infer<typeof categorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type BrandInput = z.infer<typeof brandSchema>;
export type UpdateBrandInput = z.infer<typeof updateBrandSchema>;
