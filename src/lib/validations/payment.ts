import { z } from "zod";

const positiveAmount = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) > 0, {
    message: "টাকার পরিমাণ শূন্যের বেশি হতে হবে",
  });

const ymdDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ নির্বাচন করুন");

export const receiveCustomerPaymentSchema = z.object({
  customerId: z.string().min(1, "কাস্টমার নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  date: ymdDate,
  saleId: z.string().trim().optional(),
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type ReceiveCustomerPaymentInput = z.infer<
  typeof receiveCustomerPaymentSchema
>;

export const paySupplierSchema = z.object({
  supplierId: z.string().min(1, "সাপ্লায়ার নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  date: ymdDate,
  purchaseId: z.string().trim().optional(),
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type PaySupplierInput = z.infer<typeof paySupplierSchema>;

export const cancelPaymentSchema = z.object({
  transactionId: z.string().min(1, "পেমেন্ট নির্বাচন করুন"),
  reason: z
    .string()
    .trim()
    .min(2, "বাতিলের কারণ লিখুন")
    .max(500, "কারণ সর্বোচ্চ ৫০০ অক্ষর"),
});

export type CancelPaymentInput = z.infer<typeof cancelPaymentSchema>;
