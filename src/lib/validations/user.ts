import { z } from "zod";

export const ROLE_VALUES = ["OWNER", "MANAGER", "CASHIER"] as const;

export const createUserSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(100, "নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারে"),
  phone: z
    .string()
    .trim()
    .min(6, "সঠিক ফোন নম্বর দিন")
    .max(20, "ফোন নম্বর সর্বোচ্চ ২০ অক্ষরের হতে পারে"),
  password: z
    .string()
    .min(6, "পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে")
    .max(100, "পাসওয়ার্ড সর্বোচ্চ ১০০ অক্ষরের হতে পারে"),
  role: z.enum(ROLE_VALUES, {
    message: "সঠিক রোল নির্বাচন করুন",
  }),
  isActive: z.boolean(),
});

export const updateUserSchema = z.object({
  id: z.string().min(1, "ইউজার আইডি পাওয়া যায়নি"),
  name: z
    .string()
    .trim()
    .min(2, "নাম কমপক্ষে ২ অক্ষরের হতে হবে")
    .max(100, "নাম সর্বোচ্চ ১০০ অক্ষরের হতে পারে"),
  phone: z
    .string()
    .trim()
    .min(6, "সঠিক ফোন নম্বর দিন")
    .max(20, "ফোন নম্বর সর্বোচ্চ ২০ অক্ষরের হতে পারে"),
  role: z.enum(ROLE_VALUES, {
    message: "সঠিক রোল নির্বাচন করুন",
  }),
  isActive: z.boolean(),
});

export const resetPasswordSchema = z.object({
  id: z.string().min(1, "ইউজার আইডি পাওয়া যায়নি"),
  newPassword: z
    .string()
    .min(6, "নতুন পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে")
    .max(100, "পাসওয়ার্ড সর্বোচ্চ ১০০ অক্ষরের হতে পারে"),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
