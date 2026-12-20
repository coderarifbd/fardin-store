"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createBrand,
  createCategory,
  createUnit,
  deleteBrand,
  deleteCategory,
  deleteUnit,
  updateBrand,
  updateCategory,
  updateUnit,
} from "@/lib/services/catalog";
import {
  brandSchema,
  categorySchema,
  unitSchema,
  updateBrandSchema,
  updateCategorySchema,
  updateUnitSchema,
  type BrandInput,
  type CategoryInput,
  type UnitInput,
  type UpdateBrandInput,
  type UpdateCategoryInput,
  type UpdateUnitInput,
} from "@/lib/validations/catalog";

export interface CatalogActionResult {
  success?: boolean;
  error?: string;
}

// Units (OWNER edits)
export async function createUnitAction(
  values: UnitInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = unitSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await createUnit(parsed.data, actor.id);
    revalidatePath("/settings/units");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ইউনিট তৈরি করা যায়নি",
    };
  }
}

export async function updateUnitAction(
  values: UpdateUnitInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER");
  const parsed = updateUnitSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await updateUnit(parsed.data, actor.id);
    revalidatePath("/settings/units");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ইউনিট আপডেট করা যায়নি",
    };
  }
}

export async function deleteUnitAction(id: string): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER");
  if (!id) return { error: "ইউনিট আইডি পাওয়া যায়নি" };
  try {
    await deleteUnit(id, actor.id);
    revalidatePath("/settings/units");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ইউনিট মুছে ফেলা যায়নি",
    };
  }
}

// Categories (OWNER & MANAGER)
export async function createCategoryAction(
  values: CategoryInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = categorySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await createCategory(parsed.data, actor.id);
    revalidatePath("/products/categories");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ক্যাটাগরি তৈরি করা যায়নি",
    };
  }
}

export async function updateCategoryAction(
  values: UpdateCategoryInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = updateCategorySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await updateCategory(parsed.data, actor.id);
    revalidatePath("/products/categories");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ক্যাটাগরি আপডেট করা যায়নি",
    };
  }
}

export async function deleteCategoryAction(
  id: string,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "ক্যাটাগরি আইডি পাওয়া যায়নি" };
  try {
    await deleteCategory(id, actor.id);
    revalidatePath("/products/categories");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ক্যাটাগরি মুছে ফেলা যায়নি",
    };
  }
}

// Brands (OWNER & MANAGER)
export async function createBrandAction(
  values: BrandInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = brandSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await createBrand(parsed.data, actor.id);
    revalidatePath("/products/brands");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ব্র্যান্ড তৈরি করা যায়নি",
    };
  }
}

export async function updateBrandAction(
  values: UpdateBrandInput,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = updateBrandSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await updateBrand(parsed.data, actor.id);
    revalidatePath("/products/brands");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ব্র্যান্ড আপডেট করা যায়নি",
    };
  }
}

export async function deleteBrandAction(
  id: string,
): Promise<CatalogActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "ব্র্যান্ড আইডি পাওয়া যায়নি" };
  try {
    await deleteBrand(id, actor.id);
    revalidatePath("/products/brands");
    revalidatePath("/products");
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ব্র্যান্ড মুছে ফেলা যায়নি",
    };
  }
}
