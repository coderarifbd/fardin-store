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

export const purchaseItemInputSchema = z.object({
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
});

export const salePriceUpdateInputSchema = z.object({
  productId: z.string().min(1),
  unitId: z.string().min(1),
  salePrice: nonNegativeDecString,
});

export const purchaseInputSchema = z
  .object({
    supplierId: z.string().min(1, "সাপ্লায়ার নির্বাচন করুন"),
    date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ দিন"),
    supplierMemoNo: z.string().trim().max(80).optional(),
    items: z
      .array(purchaseItemInputSchema)
      .min(1, "কমপক্ষে একটি প্রোডাক্ট যোগ করুন"),
    salePriceUpdates: z.array(salePriceUpdateInputSchema).optional(),
    discount: nonNegativeDecString,
    transportCost: nonNegativeDecString,
    paid: nonNegativeDecString,
    accountId: z.string().trim().optional(),
    note: z.string().trim().max(500).optional(),
    status: z.enum(["DRAFT", "POSTED"]),
  })
  .superRefine((data, ctx) => {
    let subtotal = new Decimal(0);
    for (const item of data.items) {
      const q = parseDec(item.qty);
      const p = parseDec(item.unitPrice);
      if (q && p) {
        subtotal = subtotal.plus(q.times(p).toDecimalPlaces(2, Decimal.ROUND_HALF_UP));
      }
    }

    const discount = data.discount ? (parseDec(data.discount) ?? new Decimal(0)) : new Decimal(0);
    const transport = data.transportCost
      ? (parseDec(data.transportCost) ?? new Decimal(0))
      : new Decimal(0);
    const paid = data.paid ? (parseDec(data.paid) ?? new Decimal(0)) : new Decimal(0);

    if (discount.gt(subtotal)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না",
        path: ["discount"],
      });
    }

    const total = subtotal.minus(discount).plus(transport);
    if (paid.gt(total)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না",
        path: ["paid"],
      });
    }

    if (paid.gt(0) && !data.accountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন",
        path: ["accountId"],
      });
    }
  });

export const cancelPurchaseSchema = z.object({
  id: z.string().min(1, "ক্রয় আইডি পাওয়া যায়নি"),
  reason: z
    .string()
    .trim()
    .min(2, "বাতিলের কারণ লিখুন")
    .max(300, "কারণ সর্বোচ্চ ৩০০ অক্ষরের হতে পারে"),
});

export const editPostedPurchaseSchema = z
  .object({
    id: z.string().min(1, "ক্রয় আইডি পাওয়া যায়নি"),
    supplierId: z.string().min(1, "সাপ্লায়ার নির্বাচন করুন"),
    date: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ দিন"),
    supplierMemoNo: z.string().trim().max(80).optional(),
    items: z
      .array(purchaseItemInputSchema)
      .min(1, "কমপক্ষে একটি প্রোডাক্ট যোগ করুন"),
    salePriceUpdates: z.array(salePriceUpdateInputSchema).optional(),
    discount: nonNegativeDecString,
    transportCost: nonNegativeDecString,
    paid: nonNegativeDecString,
    accountId: z.string().trim().optional(),
    note: z.string().trim().max(500).optional(),
    reason: z
      .string()
      .trim()
      .min(2, "সংশোধনের কারণ লিখুন")
      .max(300, "কারণ সর্বোচ্চ ৩০০ অক্ষরের হতে পারে"),
  })
  .superRefine((data, ctx) => {
    let subtotal = new Decimal(0);
    for (const item of data.items) {
      const q = parseDec(item.qty);
      const p = parseDec(item.unitPrice);
      if (q && p) {
        subtotal = subtotal.plus(
          q.times(p).toDecimalPlaces(2, Decimal.ROUND_HALF_UP),
        );
      }
    }

    const discount = data.discount
      ? (parseDec(data.discount) ?? new Decimal(0))
      : new Decimal(0);
    const transport = data.transportCost
      ? (parseDec(data.transportCost) ?? new Decimal(0))
      : new Decimal(0);
    const paid = data.paid
      ? (parseDec(data.paid) ?? new Decimal(0))
      : new Decimal(0);

    if (discount.gt(subtotal)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না",
        path: ["discount"],
      });
    }

    const total = subtotal.minus(discount).plus(transport);
    if (paid.gt(total)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না",
        path: ["paid"],
      });
    }

    if (paid.gt(0) && !data.accountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন",
        path: ["accountId"],
      });
    }
  });

export type PurchaseItemInput = z.infer<typeof purchaseItemInputSchema>;
export type SalePriceUpdateInput = z.infer<typeof salePriceUpdateInputSchema>;
export type PurchaseInput = z.infer<typeof purchaseInputSchema>;
export type CancelPurchaseInput = z.infer<typeof cancelPurchaseSchema>;
export type EditPostedPurchaseInput = z.infer<typeof editPostedPurchaseSchema>;
