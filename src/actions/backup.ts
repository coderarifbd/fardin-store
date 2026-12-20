"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import {
  restoreBackupFromZip,
  type RestoreBackupResult,
} from "@/lib/services/backup";

const MAX_ZIP_BYTES = 50 * 1024 * 1024; // 50 MB

export interface RestoreActionResult {
  success: boolean;
  result?: RestoreBackupResult;
  error?: string;
}

export async function restoreBackupAction(
  formData: FormData,
): Promise<RestoreActionResult> {
  try {
    const actor = await requireRole("OWNER");
    const confirmation = String(formData.get("confirmation") ?? "");
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return {
        success: false,
        error: "অনুগ্রহ করে একটি ব্যাকআপ .zip ফাইল নির্বাচন করুন",
      };
    }
    if (!file.name.toLowerCase().endsWith(".zip")) {
      return {
        success: false,
        error: "শুধুমাত্র .zip ব্যাকআপ ফাইল সমর্থিত",
      };
    }
    if (file.size === 0 || file.size > MAX_ZIP_BYTES) {
      return {
        success: false,
        error: "ব্যাকআপ ফাইলের সাইজ ৫০ MB এর মধ্যে হতে হবে",
      };
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await restoreBackupFromZip(buffer, confirmation, actor.id);

    revalidatePath("/", "layout");
    return { success: true, result };
  } catch (err) {
    return {
      success: false,
      error:
        err instanceof Error ? err.message : "ব্যাকআপ রিস্টোর করা যায়নি",
    };
  }
}
