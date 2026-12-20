import { z } from "zod";

const positiveAmount = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) > 0, {
    message: "টাকার পরিমাণ শূন্যের বেশি হতে হবে",
  });

const nonNegativeAmount = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) >= 0, {
    message: "টাকার পরিমাণ ০ বা তার বেশি হতে হবে",
  });

const ymdDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ নির্বাচন করুন");

export const createAccountSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "অ্যাকাউন্টের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(80, "অ্যাকাউন্টের নাম সর্বোচ্চ ৮০ অক্ষর"),
  type: z.enum(["CASH", "MOBILE_BANKING", "BANK"], {
    message: "অ্যাকাউন্টের ধরন নির্বাচন করুন",
  }),
  openingBalance: nonNegativeAmount.default("0"),
});

export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = z.object({
  id: z.string().min(1),
  name: z
    .string()
    .trim()
    .min(2, "অ্যাকাউন্টের নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(80, "অ্যাকাউন্টের নাম সর্বোচ্চ ৮০ অক্ষর"),
  type: z.enum(["CASH", "MOBILE_BANKING", "BANK"], {
    message: "অ্যাকাউন্টের ধরন নির্বাচন করুন",
  }),
});

export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const ownerCapitalSchema = z.object({
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  type: z.enum(["OWNER_INVEST", "OWNER_WITHDRAW"]),
  amount: positiveAmount,
  date: ymdDate,
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type OwnerCapitalInput = z.infer<typeof ownerCapitalSchema>;

export const accountTransferSchema = z
  .object({
    fromAccountId: z.string().min(1, "উৎস অ্যাকাউন্ট নির্বাচন করুন"),
    toAccountId: z.string().min(1, "গন্তব্য অ্যাকাউন্ট নির্বাচন করুন"),
    amount: positiveAmount,
    fee: nonNegativeAmount.optional().default("0"),
    date: ymdDate,
    note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
  })
  .superRefine((data, ctx) => {
    if (data.fromAccountId === data.toAccountId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["toAccountId"],
        message: "একই অ্যাকাউন্টে স্থানান্তর করা যাবে না",
      });
    }
  });

export type AccountTransferInput = z.infer<typeof accountTransferSchema>;
