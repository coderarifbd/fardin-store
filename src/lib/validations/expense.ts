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

export const createExpenseSchema = z.object({
  date: ymdDate,
  categoryId: z.string().min(1, "খরচের খাত নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
  recurringExpenseId: z.string().trim().optional(),
  recurringMonth: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}$/)
    .optional(),
});

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const updateExpenseSchema = z.object({
  id: z.string().min(1),
  categoryId: z.string().min(1, "খরচের খাত নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type UpdateExpenseInput = z.infer<typeof updateExpenseSchema>;

export const cancelExpenseSchema = z.object({
  id: z.string().min(1),
  reason: z
    .string()
    .trim()
    .min(2, "বাতিলের কারণ লিখুন")
    .max(500, "কারণ সর্বোচ্চ ৫০০ অক্ষর"),
});

export type CancelExpenseInput = z.infer<typeof cancelExpenseSchema>;

export const expenseCategorySchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "খাতের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(80, "খাতের নাম সর্বোচ্চ ৮০ অক্ষর"),
});

export type ExpenseCategoryInput = z.infer<typeof expenseCategorySchema>;

export const updateExpenseCategorySchema = z.object({
  id: z.string().min(1),
  name: z
    .string()
    .trim()
    .min(2, "খাতের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(80, "খাতের নাম সর্বোচ্চ ৮০ অক্ষর"),
});

export type UpdateExpenseCategoryInput = z.infer<
  typeof updateExpenseCategorySchema
>;

export const recurringExpenseSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "খরচের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(100, "নাম সর্বোচ্চ ১০০ অক্ষর"),
  categoryId: z.string().min(1, "খাত নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  dayOfMonth: z.coerce
    .number()
    .int("তারিখ পূর্ণসংখ্যা হতে হবে")
    .min(1, "মাসের তারিখ ১ থেকে ৩১ এর মধ্যে হতে হবে")
    .max(31, "মাসের তারিখ ১ থেকে ৩১ এর মধ্যে হতে হবে"),
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type RecurringExpenseInput = z.infer<typeof recurringExpenseSchema>;
