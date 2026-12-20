"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  cancelSale,
  createSale,
  type CreatedSaleMemoData,
} from "@/lib/services/sale";
import {
  cancelSaleSchema,
  createSaleSchema,
  type CancelSaleInput,
  type CreateSaleInput,
} from "@/lib/validations/sale";

export interface CreateSaleActionResult {
  success?: boolean;
  sale?: CreatedSaleMemoData;
  error?: string;
}

export interface CancelSaleActionResult {
  success?: boolean;
  error?: string;
}

export async function createSaleAction(
  values: CreateSaleInput,
): Promise<CreateSaleActionResult> {
  const actor = await requireRole("OWNER", "MANAGER", "CASHIER");
  const parsed = createSaleSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    const sale = await createSale(parsed.data, {
      id: actor.id,
      name: actor.name,
      role: actor.role,
    });
    revalidatePath("/pos");
    revalidatePath("/sales");
    revalidatePath("/products");
    revalidatePath("/customers");
    revalidatePath(`/customers/${parsed.data.customerId}`);
    return { success: true, sale };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "বিক্রয় সম্পন্ন করা যায়নি",
    };
  }
}

export async function cancelSaleAction(
  values: CancelSaleInput,
): Promise<CancelSaleActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = cancelSaleSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "বাতিলের কারণ লিখুন" };
  }

  try {
    await cancelSale(parsed.data.id, parsed.data.reason, actor.id);
    revalidatePath("/sales");
    revalidatePath(`/sales/${parsed.data.id}`);
    revalidatePath("/products");
    revalidatePath("/customers");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "বিক্রয় বাতিল করা যায়নি",
    };
  }
}
