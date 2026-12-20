import Decimal from "decimal.js";
import { z } from "zod";

function parseDec(val: string): Decimal | null {
  try {
    const d = new Decimal(val);
    return d.isFinite() ? d : null;
  } catch {
    return null;
  }
}

const positiveDecString = z
  .string()
  .trim()
  .min(1, "মান দিন")
  .refine((v) => {
    const d = parseDec(v);
    return d !== null && d.gt(0);
  }, "মান অবশ্যই শূন্যের বেশি হতে হবে");

const nonNegativeDecString = z
  .string()
  .trim()
  .refine((v) => {
    if (v === "") return true;
    const d = parseDec(v);
    return d !== null && d.gte(0);
  }, "মান ০ বা তার বেশি হতে হবে");

export const saleItemInputSchema = z.object({
  productId: z.string().min(1, "প্রোডাক্ট নির্বাচন করুন"),
  unitId: z.string().min(1, "ইউনিট নির্বাচন করুন"),
  qty: positiveDecString,
  unitPrice: z
    .string()
    .trim()
    .min(1, "দর দিন")
    .refine((v) => {
      const d = parseDec(v);
      return d !== null && d.gte(0);
    }, "দর ০ বা তার বেশি হতে হবে"),
  discount: nonNegativeDecString.optional(),
});

export const salePaymentInputSchema = z.object({
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveDecString,
});

export const createSaleSchema = z.object({
  customerId: z.string().min(1, "কাস্টমার নির্বাচন করুন"),
  items: z
    .array(saleItemInputSchema)
    .min(1, "কার্টে কমপক্ষে একটি প্রোডাক্ট যোগ করুন"),
  discount: nonNegativeDecString.optional(),
  payments: z.array(salePaymentInputSchema),
  note: z.string().trim().max(500).optional(),
});

export const cancelSaleSchema = z.object({
  id: z.string().min(1, "বিক্রয় আইডি পাওয়া যায়নি"),
  reason: z
    .string()
    .trim()
    .min(2, "বাতিলের কারণ লিখুন")
    .max(300, "কারণ সর্বোচ্চ ৩০০ অক্ষরের হতে পারে"),
});

export const editPostedSaleSchema = z.object({
  id: z.string().min(1, "বিক্রয় আইডি পাওয়া যায়নি"),
  customerId: z.string().min(1, "কাস্টমার নির্বাচন করুন"),
  date: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ দিন")
    .optional(),
  items: z
    .array(saleItemInputSchema)
    .min(1, "কার্টে কমপক্ষে একটি প্রোডাক্ট যোগ করুন"),
  discount: nonNegativeDecString.optional(),
  payments: z.array(salePaymentInputSchema),
  note: z.string().trim().max(500).optional(),
  reason: z
    .string()
    .trim()
    .min(2, "সংশোধনের কারণ লিখুন")
    .max(300, "কারণ সর্বোচ্চ ৩০০ অক্ষরের হতে পারে"),
});

export type SaleItemInput = z.infer<typeof saleItemInputSchema>;
export type SalePaymentInput = z.infer<typeof salePaymentInputSchema>;
export type CreateSaleInput = z.infer<typeof createSaleSchema>;
export type CancelSaleInput = z.infer<typeof cancelSaleSchema>;
export type EditPostedSaleInput = z.infer<typeof editPostedSaleSchema>;
