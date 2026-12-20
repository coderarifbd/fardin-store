"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createProduct,
  toggleProductActive,
  updateProduct,
} from "@/lib/services/product";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "@/lib/validations/product";

export interface ProductActionResult {
  success?: boolean;
  id?: string;
  error?: string;
}

export async function createProductAction(
  values: CreateProductInput,
): Promise<ProductActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = createProductSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    const created = await createProduct(parsed.data, actor.id);
    revalidatePath("/products");
    return { success: true, id: created.id };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "প্রোডাক্ট তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateProductAction(
  values: UpdateProductInput,
): Promise<ProductActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = updateProductSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    await updateProduct(parsed.data, actor.id);
    revalidatePath("/products");
    revalidatePath(`/products/${parsed.data.id}`);
    return { success: true, id: parsed.data.id };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "প্রোডাক্ট আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleProductActiveAction(
  id: string,
  isActive: boolean,
): Promise<ProductActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) {
    return { error: "প্রোডাক্ট আইডি পাওয়া যায়নি" };
  }

  try {
    await toggleProductActive(id, isActive, actor.id);
    revalidatePath("/products");
    revalidatePath(`/products/${id}`);
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "প্রোডাক্টের স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}
