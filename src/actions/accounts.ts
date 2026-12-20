"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  checkBalanceIntegrity,
  createAccount,
  recordOwnerCapital,
  toggleAccountActive,
  transferBetweenAccounts,
  updateAccount,
  type BalanceIntegrityResult,
} from "@/lib/services/accounts";
import {
  accountTransferSchema,
  createAccountSchema,
  ownerCapitalSchema,
  updateAccountSchema,
} from "@/lib/validations/account";

export interface SimpleActionResult {
  error?: string;
}

export async function createAccountAction(
  rawInput: unknown,
): Promise<SimpleActionResult> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = createAccountSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await createAccount(parsed.data, user.id);
    revalidatePath("/accounts");
    revalidatePath("/pos");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "অ্যাকাউন্ট তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateAccountAction(
  rawInput: unknown,
): Promise<SimpleActionResult> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = updateAccountSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await updateAccount(parsed.data, user.id);
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.id}`);
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "অ্যাকাউন্ট আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleAccountActiveAction(
  id: string,
  isActive: boolean,
): Promise<SimpleActionResult> {
  const user = await requireRole("OWNER", "MANAGER");

  try {
    await toggleAccountActive(id, isActive, user.id);
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${id}`);
    revalidatePath("/pos");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "অ্যাকাউন্টের স্ট্যাটাস পরিবর্তন করতে সমস্যা হয়েছে",
    };
  }
}

export async function recordOwnerCapitalAction(
  rawInput: unknown,
): Promise<SimpleActionResult> {
  const user = await requireRole("OWNER");
  const parsed = ownerCapitalSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await recordOwnerCapital(parsed.data, user.id);
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "মালিকের মূলধন এন্ট্রি সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export async function transferBetweenAccountsAction(
  rawInput: unknown,
): Promise<SimpleActionResult> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = accountTransferSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await transferBetweenAccounts(parsed.data, user.id);
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.fromAccountId}`);
    revalidatePath(`/accounts/${parsed.data.toAccountId}`);
    revalidatePath("/expenses");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "টাকা স্থানান্তর করতে সমস্যা হয়েছে",
    };
  }
}

export interface IntegrityCheckActionResult {
  error?: string;
  data?: BalanceIntegrityResult;
}

export async function checkBalanceIntegrityAction(): Promise<IntegrityCheckActionResult> {
  await requireRole("OWNER");

  try {
    const data = await checkBalanceIntegrity();
    return { data };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "হিসাব মিলিয়ে দেখতে সমস্যা হয়েছে",
    };
  }
}
