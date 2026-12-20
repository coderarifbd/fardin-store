"use server";

import { revalidatePath } from "next/cache";
import type { PartyType } from "@/generated/prisma/client";
import { requireRole } from "@/lib/auth-helpers";
import {
  cancelPayment,
  getPaymentFormContext,
  paySupplier,
  receiveCustomerPayment,
  type PaymentFormContextData,
  type PaymentReceiptData,
} from "@/lib/services/payments";
import { getShopInfo, type ShopInfo } from "@/lib/services/setting";
import {
  cancelPaymentSchema,
  paySupplierSchema,
  receiveCustomerPaymentSchema,
} from "@/lib/validations/payment";

export interface PaymentContextActionResult {
  error?: string;
  context?: PaymentFormContextData;
  shop?: ShopInfo;
}

export async function getPaymentFormContextAction(
  partyType: PartyType,
  partyId: string,
): Promise<PaymentContextActionResult> {
  const user =
    partyType === "SUPPLIER"
      ? await requireRole("OWNER", "MANAGER")
      : await requireRole("OWNER", "MANAGER", "CASHIER");

  try {
    const [context, shop] = await Promise.all([
      getPaymentFormContext(partyType, partyId, user.role),
      getShopInfo(),
    ]);
    if (!context) {
      return {
        error:
          partyType === "CUSTOMER"
            ? "কাস্টমার পাওয়া যায়নি বা নিষ্ক্রিয়"
            : "সাপ্লায়ার পাওয়া যায়নি বা নিষ্ক্রিয়",
      };
    }
    return { context, shop };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "পেমেন্ট তথ্য লোড করতে সমস্যা হয়েছে",
    };
  }
}

export interface PaymentSubmitActionResult {
  error?: string;
  receipt?: PaymentReceiptData;
  shop?: ShopInfo;
}

export async function receiveCustomerPaymentAction(
  rawInput: unknown,
): Promise<PaymentSubmitActionResult> {
  const user = await requireRole("OWNER", "MANAGER", "CASHIER");

  const parsed = receiveCustomerPaymentSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const [receipt, shop] = await Promise.all([
      receiveCustomerPayment(parsed.data, {
        id: user.id,
        name: user.name,
        role: user.role,
      }),
      getShopInfo(),
    ]);

    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    revalidatePath("/customers");
    revalidatePath(`/customers/${parsed.data.customerId}`);
    revalidatePath("/dues");
    revalidatePath("/sales");
    revalidatePath("/pos");

    return { receipt, shop };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "বাকি আদায় সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export async function paySupplierAction(
  rawInput: unknown,
): Promise<PaymentSubmitActionResult> {
  const user = await requireRole("OWNER", "MANAGER");

  const parsed = paySupplierSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const [receipt, shop] = await Promise.all([
      paySupplier(parsed.data, { id: user.id, name: user.name }),
      getShopInfo(),
    ]);

    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${parsed.data.supplierId}`);
    revalidatePath("/dues");
    revalidatePath("/purchases");

    return { receipt, shop };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "পরিশোধ সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export async function cancelPaymentAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");

  const parsed = cancelPaymentSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await cancelPayment(parsed.data, user.id);

    revalidatePath("/accounts");
    revalidatePath("/customers");
    revalidatePath("/suppliers");
    revalidatePath("/dues");
    revalidatePath("/sales");
    revalidatePath("/purchases");
    revalidatePath("/pos");

    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "পেমেন্ট বাতিল করতে সমস্যা হয়েছে",
    };
  }
}
