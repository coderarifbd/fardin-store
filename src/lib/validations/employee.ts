import { z } from "zod";

const bdPhone = z
  .string()
  .trim()
  .refine((v) => v === "" || /^01[3-9]\d{8}$/.test(v), {
    message: "সঠিক বাংলাদেশি ফোন নম্বর দিন (যেমন: 017XXXXXXXX)",
  })
  .optional();

const ymdDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "সঠিক তারিখ নির্বাচন করুন");

const yearMonth = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "সঠিক মাস নির্বাচন করুন (YYYY-MM)");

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

export const createEmployeeSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(100, "নাম সর্বোচ্চ ১০০ অক্ষর"),
  phone: bdPhone,
  address: z.string().trim().max(300, "ঠিকানা সর্বোচ্চ ৩০০ অক্ষর").optional(),
  designation: z
    .string()
    .trim()
    .max(80, "পদবি সর্বোচ্চ ৮০ অক্ষর")
    .optional(),
  joinDate: ymdDate,
  monthlySalary: positiveAmount,
  userId: z.string().trim().optional(),
});

export type CreateEmployeeInput = z.infer<typeof createEmployeeSchema>;

export const updateEmployeeSchema = createEmployeeSchema.extend({
  id: z.string().min(1),
});

export type UpdateEmployeeInput = z.infer<typeof updateEmployeeSchema>;

export const saveDailyAttendanceSchema = z.object({
  date: ymdDate,
  entries: z
    .array(
      z.object({
        employeeId: z.string().min(1),
        status: z.enum(["PRESENT", "ABSENT", "HALF_DAY", "LEAVE"]),
      }),
    )
    .min(1, "কমপক্ষে একজন কর্মচারীর হাজিরা নির্বাচন করুন"),
});

export type SaveDailyAttendanceInput = z.infer<
  typeof saveDailyAttendanceSchema
>;

export const giveAdvanceSchema = z.object({
  employeeId: z.string().min(1, "কর্মচারী নির্বাচন করুন"),
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  amount: positiveAmount,
  date: ymdDate,
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type GiveAdvanceInput = z.infer<typeof giveAdvanceSchema>;

export const paySalaryRowSchema = z.object({
  employeeId: z.string().min(1, "কর্মচারী নির্বাচন করুন"),
  month: yearMonth,
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  bonus: nonNegativeAmount.default("0"),
  otherDeduction: nonNegativeAmount.default("0"),
  advanceAdjusted: nonNegativeAmount.default("0"),
  note: z.string().trim().max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর").optional(),
});

export type PaySalaryRowInput = z.infer<typeof paySalaryRowSchema>;

export const paySalaryBulkSchema = z.object({
  month: yearMonth,
  accountId: z.string().min(1, "অ্যাকাউন্ট নির্বাচন করুন"),
  rows: z
    .array(
      z.object({
        employeeId: z.string().min(1),
        bonus: nonNegativeAmount.default("0"),
        otherDeduction: nonNegativeAmount.default("0"),
        advanceAdjusted: nonNegativeAmount.default("0"),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .min(1, "কমপক্ষে একজন কর্মচারী নির্বাচন করুন"),
});

export type PaySalaryBulkInput = z.infer<typeof paySalaryBulkSchema>;

export const cancelSalarySchema = z.object({
  salaryPaymentId: z.string().min(1, "বেতন এন্ট্রি নির্বাচন করুন"),
  reason: z
    .string()
    .trim()
    .min(2, "বাতিলের কারণ লিখুন")
    .max(500, "কারণ সর্বোচ্চ ৫০০ অক্ষর"),
});

export type CancelSalaryInput = z.infer<typeof cancelSalarySchema>;
