"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  cancelExpense,
  createExpense,
  createExpenseCategory,
  createRecurringExpense,
  deleteExpenseCategory,
  getExpenseFormContext,
  toggleExpenseCategoryActive,
  toggleRecurringExpenseActive,
  updateExpenseCategory,
  updateRecurringExpense,
  updateSameDayExpense,
  type CreateExpenseResult,
  type ExpenseFormContextData,
} from "@/lib/services/expenses";
import {
  cancelExpenseSchema,
  createExpenseSchema,
  expenseCategorySchema,
  recurringExpenseSchema,
  updateExpenseCategorySchema,
  updateExpenseSchema,
} from "@/lib/validations/expense";

export async function getExpenseFormContextAction(): Promise<{
  error?: string;
  context?: ExpenseFormContextData;
}> {
  const user = await requireRole("OWNER", "MANAGER", "CASHIER");
  try {
    const context = await getExpenseFormContext(user.role);
    return { context };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "খরচের তথ্য লোড করতে সমস্যা হয়েছে",
    };
  }
}

export async function createExpenseAction(
  rawInput: unknown,
): Promise<{ error?: string; result?: CreateExpenseResult }> {
  const user = await requireRole("OWNER", "MANAGER", "CASHIER");
  const parsed = createExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const result = await createExpense(parsed.data, {
      id: user.id,
      role: user.role,
    });
    revalidatePath("/expenses");
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    return { result };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খরচ সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateExpenseAction(
  rawInput: unknown,
): Promise<{ error?: string; wentNegative?: boolean }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = updateExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const res = await updateSameDayExpense(parsed.data, user.id);
    revalidatePath("/expenses");
    revalidatePath("/accounts");
    return { wentNegative: res.wentNegative };
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খরচ আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function cancelExpenseAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = cancelExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "বাতিলের কারণ লিখুন",
    };
  }

  try {
    await cancelExpense(parsed.data, user.id);
    revalidatePath("/expenses");
    revalidatePath("/accounts");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খরচ বাতিল করতে সমস্যা হয়েছে",
    };
  }
}

// Categories (OWNER / MANAGER)
export async function createExpenseCategoryAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = expenseCategorySchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "সঠিক নাম লিখুন",
    };
  }

  try {
    await createExpenseCategory(parsed.data, user.id);
    revalidatePath("/expenses/categories");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খাত তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateExpenseCategoryAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = updateExpenseCategorySchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "সঠিক নাম লিখুন",
    };
  }

  try {
    await updateExpenseCategory(parsed.data, user.id);
    revalidatePath("/expenses/categories");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খাত আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleExpenseCategoryActiveAction(
  id: string,
  isActive: boolean,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  try {
    await toggleExpenseCategoryActive(id, isActive, user.id);
    revalidatePath("/expenses/categories");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}

export async function deleteExpenseCategoryAction(
  id: string,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  try {
    await deleteExpenseCategory(id, user.id);
    revalidatePath("/expenses/categories");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "খাত মুছে ফেলা যায়নি",
    };
  }
}

// Recurring Expenses (OWNER only)
export async function createRecurringExpenseAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER");
  const parsed = recurringExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await createRecurringExpense(parsed.data, user.id);
    revalidatePath("/expenses/recurring");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "নিয়মিত খরচ তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateRecurringExpenseAction(
  id: string,
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER");
  const parsed = recurringExpenseSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await updateRecurringExpense(id, parsed.data, user.id);
    revalidatePath("/expenses/recurring");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "নিয়মিত খরচ আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleRecurringExpenseActiveAction(
  id: string,
  isActive: boolean,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER");
  try {
    await toggleRecurringExpenseActive(id, isActive, user.id);
    revalidatePath("/expenses/recurring");
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}
