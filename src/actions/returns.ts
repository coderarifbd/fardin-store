"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createPurchaseReturn,
  createSaleReturn,
  type SaleReturnSlipData,
} from "@/lib/services/returns";
import {
  createPurchaseReturnSchema,
  createSaleReturnSchema,
} from "@/lib/validations/returns";

export interface SaleReturnActionResult {
  error?: string;
  returnSlip?: SaleReturnSlipData;
}

export async function createSaleReturnAction(
  rawInput: unknown,
): Promise<SaleReturnActionResult> {
  const user = await requireRole("OWNER", "MANAGER", "CASHIER");

  const parsed = createSaleReturnSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const returnSlip = await createSaleReturn(parsed.data, {
      id: user.id,
      name: user.name,
      role: user.role,
    });

    revalidatePath("/sales");
    revalidatePath(`/sales/${parsed.data.saleId}`);
    revalidatePath("/products");
    revalidatePath("/stock");
    revalidatePath("/customers");
    revalidatePath("/pos");

    return { returnSlip };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "বিক্রয় ফেরত সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export interface PurchaseReturnActionResult {
  error?: string;
  returnId?: string;
}

export async function createPurchaseReturnAction(
  rawInput: unknown,
): Promise<PurchaseReturnActionResult> {
  const user = await requireRole("OWNER", "MANAGER");

  const parsed = createPurchaseReturnSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const res = await createPurchaseReturn(parsed.data, user.id);

    revalidatePath("/purchases");
    revalidatePath(`/purchases/${parsed.data.purchaseId}`);
    revalidatePath("/products");
    revalidatePath("/stock");
    revalidatePath("/suppliers");

    return { returnId: res.id };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "ক্রয় ফেরত সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}
