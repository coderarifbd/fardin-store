import { z } from "zod";

const positiveNumString = z
  .string()
  .trim()
  .refine((v) => v !== "" && !Number.isNaN(Number(v)) && Number(v) > 0, {
    message: "পরিমাণ শূন্যের বেশি হতে হবে",
  });

export const stockAdjustmentSchema = z
  .object({
    productId: z.string().min(1, "প্রোডাক্ট নির্বাচন করুন"),
    unitId: z.string().min(1, "ইউনিট নির্বাচন করুন"),
    direction: z.enum(["IN", "OUT"], {
      message: "দিক (+ বৃদ্ধি বা − কমানো) নির্বাচন করুন",
    }),
    qty: positiveNumString,
    reason: z.enum(["ADJUSTMENT", "DAMAGE"], {
      message: "কারণ নির্বাচন করুন",
    }),
    note: z
      .string()
      .trim()
      .min(2, "বিস্তারিত কারণ (নোট) লেখা বাধ্যতামূলক")
      .max(500, "নোট সর্বোচ্চ ৫০০ অক্ষর"),
  })
  .superRefine((data, ctx) => {
    if (data.reason === "DAMAGE" && data.direction === "IN") {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["direction"],
        message: "নষ্ট/হারানো এন্ট্রি শুধুমাত্র স্টক কমানোর (−) জন্য প্রযোজ্য",
      });
    }
  });

export type StockAdjustmentInput = z.infer<typeof stockAdjustmentSchema>;
