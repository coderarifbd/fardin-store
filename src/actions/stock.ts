"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createStockAdjustment,
  reconcileStock,
  type StockAdjustmentResult,
  type StockReconciliationResult,
} from "@/lib/services/stock";
import { stockAdjustmentSchema } from "@/lib/validations/stock";

export interface StockAdjustmentActionResult {
  error?: string;
  result?: StockAdjustmentResult;
}

export async function createStockAdjustmentAction(
  rawInput: unknown,
): Promise<StockAdjustmentActionResult> {
  const user = await requireRole("OWNER", "MANAGER");

  const parsed = stockAdjustmentSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const result = await createStockAdjustment(parsed.data, user.id);

    revalidatePath("/stock");
    revalidatePath(`/stock/${parsed.data.productId}`);
    revalidatePath("/products");
    revalidatePath(`/products/${parsed.data.productId}`);
    revalidatePath("/pos");

    return { result };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "স্টক সমন্বয় সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export interface ReconcileStockActionResult {
  error?: string;
  data?: StockReconciliationResult;
}

export async function reconcileStockAction(): Promise<ReconcileStockActionResult> {
  await requireRole("OWNER");

  try {
    const data = await reconcileStock();
    return { data };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "স্টক মিলিয়ে দেখতে সমস্যা হয়েছে",
    };
  }
}
