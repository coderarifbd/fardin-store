"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { signIn, signOut } from "@/auth";
import { loginSchema, type LoginInput } from "@/lib/validations/auth";

export interface LoginActionResult {
  success?: boolean;
  error?: string;
}

export async function loginAction(
  values: LoginInput,
): Promise<LoginActionResult> {
  const parsed = loginSchema.safeParse(values);
  if (!parsed.success) {
    const firstIssue = parsed.error.issues[0]?.message;
    return { error: firstIssue ?? "সঠিক তথ্য দিন" };
  }

  try {
    await signIn("credentials", {
      phone: parsed.data.phone,
      password: parsed.data.password,
      redirect: false,
    });
    return { success: true };
  } catch (error) {
    if (error instanceof CredentialsSignin) {
      if (error.code === "rate_limited") {
        return {
          error: "অনেকবার ভুল চেষ্টা হয়েছে। ১০ মিনিট পর আবার চেষ্টা করুন।",
        };
      }
      return { error: "ফোন নম্বর বা পাসওয়ার্ড ভুল" };
    }

    if (error instanceof AuthError) {
      return { error: "ফোন নম্বর বা পাসওয়ার্ড ভুল" };
    }

    throw error;
  }
}

export async function logoutAction(): Promise<void> {
  await signOut({ redirectTo: "/login" });
}
