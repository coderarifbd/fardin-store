"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/lib/auth-helpers";
import {
  commitImport,
  parseAndValidateImport,
  type ImportCommitResult,
  type ImportEntityType,
  type ImportPreviewResult,
} from "@/lib/services/import";

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

const typeSchema = z.enum(["products", "customers", "suppliers"]);

async function extractUpload(formData: FormData): Promise<{
  type: ImportEntityType;
  buffer: Buffer;
}> {
  const rawType = formData.get("type");
  const parsedType = typeSchema.safeParse(rawType);
  if (!parsedType.success) {
    throw new Error("ইমপোর্টের ধরন সঠিক নয়");
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    throw new Error("অনুগ্রহ করে একটি .xlsx ফাইল নির্বাচন করুন");
  }
  if (!file.name.toLowerCase().endsWith(".xlsx")) {
    throw new Error("শুধুমাত্র .xlsx (Excel) ফাইল সমর্থিত");
  }
  if (file.size === 0 || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("ফাইলের সাইজ ১ বাইট থেকে ৫ MB এর মধ্যে হতে হবে");
  }

  const arr = await file.arrayBuffer();
  return { type: parsedType.data, buffer: Buffer.from(arr) };
}

export interface PreviewImportActionResult {
  success: boolean;
  preview?: ImportPreviewResult;
  error?: string;
}

export async function previewImportAction(
  formData: FormData,
): Promise<PreviewImportActionResult> {
  try {
    await requireRole("OWNER");
    const { type, buffer } = await extractUpload(formData);
    const preview = await parseAndValidateImport(type, buffer);

    // Strip internal _parsed objects before sending over RSC boundary
    if (preview.productRows) {
      preview.productRows = preview.productRows.map(
        ({ _parsed: _omit, ...rest }) => {
          void _omit;
          return rest;
        },
      );
    }

    return { success: true, preview };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "ফাইল বিশ্লেষণ করা যায়নি",
    };
  }
}

export interface CommitImportActionResult {
  success: boolean;
  result?: ImportCommitResult;
  error?: string;
}

export async function commitImportAction(
  formData: FormData,
): Promise<CommitImportActionResult> {
  try {
    const actor = await requireRole("OWNER");
    const { type, buffer } = await extractUpload(formData);
    const result = await commitImport(type, buffer, actor.id);

    revalidatePath("/products");
    revalidatePath("/stock");
    revalidatePath("/customers");
    revalidatePath("/suppliers");
    revalidatePath("/settings/audit");
    revalidatePath("/");

    return { success: true, result };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : "ইমপোর্ট সম্পন্ন করা যায়নি",
    };
  }
}
