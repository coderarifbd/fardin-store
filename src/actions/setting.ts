"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  updateSettings,
  type FullSettingData,
} from "@/lib/services/setting";
import {
  updateSettingsSchema,
  type UpdateSettingsInput,
} from "@/lib/validations/setting";

export interface SettingActionResult {
  success: boolean;
  data?: FullSettingData;
  error?: string;
}

export async function updateSettingsAction(
  input: UpdateSettingsInput,
): Promise<SettingActionResult> {
  try {
    const actor = await requireRole("OWNER");
    const parsed = updateSettingsSchema.safeParse(input);
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? "তথ্য সঠিক নয়",
      };
    }

    const updated = await updateSettings(parsed.data, actor.id);
    revalidatePath("/", "layout");
    revalidatePath("/settings");
    revalidatePath("/pos");
    revalidatePath("/reports");
    revalidatePath("/products/new");
    return { success: true, data: updated };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "সেটিংস সংরক্ষণ করা যায়নি",
    };
  }
}
