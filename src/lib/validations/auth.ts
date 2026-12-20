import { z } from "zod";

export const loginSchema = z.object({
  phone: z
    .string()
    .trim()
    .min(1, "ফোন নম্বর দিন"),
  password: z
    .string()
    .min(1, "পাসওয়ার্ড দিন"),
});

export type LoginInput = z.infer<typeof loginSchema>;
