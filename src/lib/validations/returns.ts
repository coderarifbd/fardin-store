import { z } from "zod";

const positiveNumString = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) > 0, {
    message: "পরিমাণ শূন্যের বেশি হতে হবে",
  });

const nonNegativeNumString = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 0, {
    message: "টাকার পরিমাণ ০ বা তার বেশি হতে হবে",
  });

export const saleReturnItemSchema = z.object({
  saleItemId: z.string().min(1, "বিক্রয় আইটেম নির্বাচন করুন"),
  qty: positiveNumString,
  amount: nonNegativeNumString,
});

export const createSaleReturnSchema = z
  .object({
    saleId: z.string().min(1, "বিক্রয় নির্বাচন করুন"),
    refundMethod: z.enum(["CASH_REFUND", "REDUCE_DUE"], {
      message: "ফেরতের ধরন নির্বাচন করুন",
    }),
    accountId: z.string().trim().optional(),
    note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
    items: z
      .array(saleReturnItemSchema)
      .min(1, "কমপক্ষে একটি প্রোডাক্টের ফেরত পরিমাণ দিন"),
  })
  .superRefine((data, ctx) => {
    if (data.refundMethod === "CASH_REFUND" && !data.accountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["accountId"],
        message: "নগদ ফেরতের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন",
      });
    }
  });

export type SaleReturnItemInput = z.infer<typeof saleReturnItemSchema>;
export type CreateSaleReturnInput = z.infer<typeof createSaleReturnSchema>;

export const purchaseReturnItemSchema = z.object({
  purchaseItemId: z.string().min(1, "ক্রয় আইটেম নির্বাচন করুন"),
  qty: positiveNumString,
  amount: nonNegativeNumString,
});

export const createPurchaseReturnSchema = z
  .object({
    purchaseId: z.string().min(1, "ক্রয় নির্বাচন করুন"),
    settlementMethod: z.enum(["REDUCE_DUE", "CASH_REFUND"], {
      message: "সমন্বয়ের ধরন নির্বাচন করুন",
    }),
    accountId: z.string().trim().optional(),
    note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
    items: z
      .array(purchaseReturnItemSchema)
      .min(1, "কমপক্ষে একটি প্রোডাক্টের ফেরত পরিমাণ দিন"),
  })
  .superRefine((data, ctx) => {
    if (data.settlementMethod === "CASH_REFUND" && !data.accountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["accountId"],
        message: "নগদ ফেরত গ্রহণের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন",
      });
    }
  });

export type PurchaseReturnItemInput = z.infer<typeof purchaseReturnItemSchema>;
export type CreatePurchaseReturnInput = z.infer<
  typeof createPurchaseReturnSchema
>;
