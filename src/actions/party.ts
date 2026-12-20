"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  createCustomer,
  createSupplier,
  quickCreateCustomer,
  toggleCustomerActive,
  toggleSupplierActive,
  updateCustomer,
  updateSupplier,
} from "@/lib/services/party";
import {
  createPartySchema,
  quickCustomerSchema,
  updatePartySchema,
  type CreatePartyInput,
  type QuickCustomerInput,
  type UpdatePartyInput,
} from "@/lib/validations/party";

export interface PartyActionResult {
  success?: boolean;
  id?: string;
  error?: string;
}

export interface QuickCustomerActionResult {
  success?: boolean;
  customer?: { id: string; name: string; phone: string };
  error?: string;
}

// ---------------------------------------------------------------------------
// Suppliers (OWNER & MANAGER only)
// ---------------------------------------------------------------------------

export async function createSupplierAction(
  values: CreatePartyInput,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = createPartySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    const created = await createSupplier(parsed.data, actor.id);
    revalidatePath("/suppliers");
    return { success: true, id: created.id };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "সাপ্লায়ার তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateSupplierAction(
  values: UpdatePartyInput,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = updatePartySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await updateSupplier(parsed.data, actor.id);
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${parsed.data.id}`);
    return { success: true, id: parsed.data.id };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "সাপ্লায়ার আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleSupplierActiveAction(
  id: string,
  isActive: boolean,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "সাপ্লায়ার আইডি পাওয়া যায়নি" };
  try {
    await toggleSupplierActive(id, isActive, actor.id);
    revalidatePath("/suppliers");
    revalidatePath(`/suppliers/${id}`);
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "সাপ্লায়ারের স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}

// ---------------------------------------------------------------------------
// Customers (OWNER & MANAGER full; CASHIER can add with 0 opening balance)
// ---------------------------------------------------------------------------

export async function createCustomerAction(
  values: CreatePartyInput,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER", "CASHIER");
  const parsed = createPartySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    const created = await createCustomer(parsed.data, actor.id, actor.role);
    revalidatePath("/customers");
    return { success: true, id: created.id };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "কাস্টমার তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function quickCreateCustomerAction(
  values: QuickCustomerInput,
): Promise<QuickCustomerActionResult> {
  const actor = await requireRole("OWNER", "MANAGER", "CASHIER");
  const parsed = quickCustomerSchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    const customer = await quickCreateCustomer(parsed.data, actor.id);
    revalidatePath("/customers");
    return { success: true, customer };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "কাস্টমার তৈরি করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateCustomerAction(
  values: UpdatePartyInput,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  const parsed = updatePartySchema.safeParse(values);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "সঠিক তথ্য দিন" };
  }
  try {
    await updateCustomer(parsed.data, actor.id);
    revalidatePath("/customers");
    revalidatePath(`/customers/${parsed.data.id}`);
    return { success: true, id: parsed.data.id };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "কাস্টমার আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleCustomerActiveAction(
  id: string,
  isActive: boolean,
): Promise<PartyActionResult> {
  const actor = await requireRole("OWNER", "MANAGER");
  if (!id) return { error: "কাস্টমার আইডি পাওয়া যায়নি" };
  try {
    await toggleCustomerActive(id, isActive, actor.id);
    revalidatePath("/customers");
    revalidatePath(`/customers/${id}`);
    return { success: true };
  } catch (error) {
    return {
      error:
        error instanceof Error
          ? error.message
          : "কাস্টমারের স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}
