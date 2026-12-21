"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth-helpers";
import {
  cleanupDuplicateProducts,
  createProduct,
  findDuplicateProducts,
  toggleProductActive,
  updateProduct,
  type CleanupDuplicatesResult,
  type DuplicateProductsReport,
} from "@/lib/services/product";
import {
  createProductSchema,
  updateProductSchema,
  type CreateProductInput,
  type UpdateProductInput,
} from "@/lib/validations/product";

const cleanupIdsSchema = z
  .array(z.string().min(1))
  .min(1, "ডিলিট করার জন্য কমপক্ষে একটি ডুপ্লিকেট প্রোডাক্ট নির্বাচন করুন")
  .max(1000, "একবারে সর্বোচ্চ ১০০০টি প্রোডাক্ট ক্লিন করা যাবে");

export interface ProductActionResult {
  success?: boolean;
  id?: string;
  error?: string;
}

export interface FindDuplicatesActionResult {
  success?: boolean;
  report?: DuplicateProductsReport;
  error?: string;
}

export interface CleanupDuplicatesActionResult {
  success?: boolean;
  result?: CleanupDuplicatesResult;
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

export async function findDuplicateProductsAction(): Promise<FindDuplicatesActionResult> {
  await requireRole("OWNER");
  try {
    const report = await findDuplicateProducts();
    return { success: true, report };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "ডুপ্লিকেট প্রোডাক্ট চেক করা যায়নি",
    };
  }
}

export async function cleanupDuplicateProductsAction(
  productIds: string[],
): Promise<CleanupDuplicatesActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = cleanupIdsSchema.safeParse(productIds);
  if (!parsed.success) {
    return {
      error:
        parsed.error.issues[0]?.message ??
        "সঠিক ডুপ্লিকেট প্রোডাক্ট নির্বাচন করুন",
    };
  }

  try {
    const result = await cleanupDuplicateProducts(parsed.data, actor.id);
    revalidatePath("/products");
    revalidatePath("/stock");
    revalidatePath("/pos");
    revalidatePath("/purchases/new");
    revalidatePath("/settings/audit");
    revalidatePath("/");
    return { success: true, result };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "ডুপ্লিকেট প্রোডাক্ট ক্লিনআপ করা যায়নি",
    };
  }
}
