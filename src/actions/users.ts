"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createUser,
  resetUserPassword,
  updateUser,
} from "@/lib/services/user";
import {
  createUserSchema,
  resetPasswordSchema,
  updateUserSchema,
  type CreateUserInput,
  type ResetPasswordInput,
  type UpdateUserInput,
} from "@/lib/validations/user";

export interface ActionResult {
  success?: boolean;
  error?: string;
}

export async function createUserAction(
  values: CreateUserInput,
): Promise<ActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = createUserSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    await createUser(parsed.data, actor.id);
    revalidatePath("/users");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "ইউজার তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateUserAction(
  values: UpdateUserInput,
): Promise<ActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = updateUserSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    await updateUser(parsed.data, actor.id);
    revalidatePath("/users");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "ইউজার আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function resetPasswordAction(
  values: ResetPasswordInput,
): Promise<ActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = resetPasswordSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    await resetUserPassword(parsed.data, actor.id);
    revalidatePath("/users");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "পাসওয়ার্ড রিসেট করতে সমস্যা হয়েছে",
    };
  }
}
