import Decimal from "decimal.js";
import { z } from "zod";

export const BD_PHONE_REGEX = /^01\d{9}$/;

const optionalBdPhone = z
  .string()
  .trim()
  .refine((val) => val === "" || BD_PHONE_REGEX.test(val), {
    message: "সঠিক বাংলাদেশি ফোন নম্বর দিন (যেমন: 01712345678)",
  })
  .optional();

const requiredBdPhone = z
  .string()
  .trim()
  .min(1, "ফোন নম্বর দিন")
  .regex(
    BD_PHONE_REGEX,
    "সঠিক বাংলাদেশি ফোন নম্বর দিন (যেমন: 01712345678)",
  );

const nonNegativeMoneyString = z
  .string()
  .trim()
  .refine(
    (val) => {
      if (val === "") return true;
      try {
        const d = new Decimal(val);
        return d.isFinite() && d.gte(0);
      } catch {
        return false;
      }
    },
    { message: "শুরুর বাকি ০ বা তার বেশি হতে হবে" },
  )
  .optional();

export const createPartySchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "নাম দিন")
    .max(120, "নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারে"),
  phone: optionalBdPhone,
  address: z
    .string()
    .trim()
    .max(250, "ঠিকানা সর্বোচ্চ ২৫০ অক্ষরের হতে পারে")
    .optional(),
  openingBalance: nonNegativeMoneyString,
});

export const updatePartySchema = z.object({
  id: z.string().min(1, "আইডি পাওয়া যায়নি"),
  name: z
    .string()
    .trim()
    .min(1, "নাম দিন")
    .max(120, "নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারে"),
  phone: optionalBdPhone,
  address: z
    .string()
    .trim()
    .max(250, "ঠিকানা সর্বোচ্চ ২৫০ অক্ষরের হতে পারে")
    .optional(),
});

export const quickCustomerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "কাস্টমারের নাম দিন")
    .max(120, "নাম সর্বোচ্চ ১২০ অক্ষরের হতে পারে"),
  phone: requiredBdPhone,
});

export type CreatePartyInput = z.infer<typeof createPartySchema>;
export type UpdatePartyInput = z.infer<typeof updatePartySchema>;
export type QuickCustomerInput = z.infer<typeof quickCustomerSchema>;
