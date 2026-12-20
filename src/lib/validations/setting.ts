import { z } from "zod";
import Decimal from "decimal.js";

const MAX_LOGO_DATA_URL_CHARS = 280_000; // ~200 KB binary encoded as base64

const nonNegativeDecimalSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!val) return false;
    try {
      const d = new Decimal(val);
      return d.isFinite() && d.gte(0);
    } catch {
      return false;
    }
  }, "শূন্য বা ধনাত্মক সংখ্যা দিন");

const discountPctSchema = z
  .string()
  .trim()
  .refine((val) => {
    if (!val) return false;
    try {
      const d = new Decimal(val);
      return d.isFinite() && d.gte(0) && d.lte(100);
    } catch {
      return false;
    }
  }, "ছাড়ের হার ০ থেকে ১০০% এর মধ্যে হতে হবে");

const prefixSchema = z
  .string()
  .trim()
  .min(1, "প্রিফিক্স আবশ্যক")
  .max(12, "সর্বোচ্চ ১২ অক্ষর")
  .regex(/^[A-Za-z0-9_-]+$/, "শুধু ইংরেজি অক্ষর, সংখ্যা, - বা _ ব্যবহার করুন")
  .transform((s) => s.toUpperCase());

const logoUrlSchema = z
  .string()
  .trim()
  .nullable()
  .optional()
  .refine((val) => {
    if (!val) return true;
    if (val.length > MAX_LOGO_DATA_URL_CHARS) return false;
    return (
      /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(val) ||
      /^\/uploads\/[A-Za-z0-9._-]+$/.test(val)
    );
  }, "লোগো PNG/JPG/WebP ফরম্যাটে এবং ২০০ KB এর কম হতে হবে");

export const updateSettingsSchema = z.object({
  shopName: z
    .string()
    .trim()
    .min(2, "দোকানের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(120, "দোকানের নাম সর্বোচ্চ ১২০ অক্ষর"),
  address: z.string().trim().max(300, "ঠিকানা সর্বোচ্চ ৩০০ অক্ষর").default(""),
  phone: z.string().trim().max(40, "ফোন নম্বর সর্বোচ্চ ৪০ অক্ষর").default(""),
  logoUrl: logoUrlSchema,
  memoFooter: z
    .string()
    .trim()
    .max(300, "মেমো ফুটার সর্বোচ্চ ৩০০ অক্ষর")
    .nullable()
    .optional(),
  invoicePrefix: prefixSchema,
  purchasePrefix: prefixSchema,
  showBanglaDigitsOnMemo: z.boolean(),
  defaultPrintSize: z.enum(["80mm", "a4"]),
  allowNegativeStock: z.boolean(),
  cashierMaxDiscountPct: discountPctSchema,
  cashierExpenseLimit: nonNegativeDecimalSchema,
  defaultSaleUnitMode: z.enum(["PRODUCT_DEFAULT", "BASE_UNIT"]),
  fiscalYearStartMonth: z.coerce
    .number()
    .int()
    .min(1, "১ থেকে ১২ এর মধ্যে মাস নির্বাচন করুন")
    .max(12, "১ থেকে ১২ এর মধ্যে মাস নির্বাচন করুন"),
  defaultLowStock: nonNegativeDecimalSchema,
});

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
