"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  cancelPurchase,
  createPurchase,
  editPostedPurchase,
  postDraftPurchase,
  updateDraftPurchase,
} from "@/lib/services/purchase";
import {
  cancelPurchaseSchema,
  editPostedPurchaseSchema,
  purchaseInputSchema,
  type CancelPurchaseInput,
  type EditPostedPurchaseInput,
  type PurchaseInput,
} from "@/lib/validations/purchase";

export interface PurchaseActionResult {
  success?: boolean;
  id?: string;
  invoiceNo?: string;
  error?: string;
}

export async function createPurchaseAction(
  values: PurchaseInput,
): Promise<PurchaseActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = purchaseInputSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    const result = await createPurchase(parsed.data, actor.id);
    revalidatePath("/purchases");
    revalidatePath("/products");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${parsed.data.supplierId}`);
    return { success: true, id: result.id, invoiceNo: result.invoiceNo };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ক্রয় সংরক্ষণ করা যায়নি",
    };
  }
}

export async function updateDraftPurchaseAction(
  id: string,
  values: PurchaseInput,
): Promise<PurchaseActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "ক্রয় আইডি পাওয়া যায়নি" };

  const parsed = purchaseInputSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    const result = await updateDraftPurchase(id, parsed.data, actor.id);
    revalidatePath("/purchases");
    revalidatePath(`/purchases/${id}`);
    revalidatePath("/products");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${parsed.data.supplierId}`);
    return { success: true, id: result.id, invoiceNo: result.invoiceNo };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "খসড়া আপডেট করা যায়নি",
    };
  }
}

export async function postDraftPurchaseAction(
  id: string,
  accountId?: string,
): Promise<PurchaseActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "ক্রয় আইডি পাওয়া যায়নি" };

  try {
    await postDraftPurchase(id, accountId, actor.id);
    revalidatePath("/purchases");
    revalidatePath(`/purchases/${id}`);
    revalidatePath("/products");
    revalidatePath("/pos");
    revalidatePath("/suppliers");
    return { success: true, id };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ক্রয় পোস্ট করা যায়নি",
    };
  }
}

export async function editPostedPurchaseAction(
  values: EditPostedPurchaseInput,
): Promise<PurchaseActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = editPostedPurchaseSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }

  try {
    const result = await editPostedPurchase(parsed.data, actor.id);
    revalidatePath("/purchases");
    revalidatePath(`/purchases/${parsed.data.id}`);
    revalidatePath("/products");
    revalidatePath("/pos");
    revalidatePath("/stock");
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${parsed.data.supplierId}`);
    revalidatePath("/accounts");
    revalidatePath("/dues");
    revalidatePath("/reports");
    revalidatePath("/");
    return { success: true, id: result.id, invoiceNo: result.invoiceNo };
  } catch (error) {
    return {
      error:
        error instanceof Error ? error.message : "ক্রয় সংশোধন করা যায়নি",
    };
  }
}

export async function cancelPurchaseAction(
  values: CancelPurchaseInput,
): Promise<PurchaseActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = cancelPurchaseSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "বাতিলের কারণ লিখুন" };
  }

  try {
    await cancelPurchase(parsed.data.id, parsed.data.reason, actor.id);
    revalidatePath("/purchases");
    revalidatePath(`/purchases/${parsed.data.id}`);
    revalidatePath("/products");
    revalidatePath("/suppliers");
    return { success: true, id: parsed.data.id };
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "ক্রয় বাতিল করা যায়নি",
    };
  }
}
