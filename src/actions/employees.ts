"use server";

import { revalidatePath } from "next/cache";
import { requireRole } from "@/lib/auth-helpers";
import { saveDailyAttendance } from "@/lib/services/attendance";
import {
  createEmployee,
  giveEmployeeAdvance,
  toggleEmployeeActive,
  updateEmployee,
} from "@/lib/services/employees";
import {
  cancelSalaryPayment,
  payEmployeeSalary,
  type SalarySlipData,
} from "@/lib/services/salary";
import {
  cancelSalarySchema,
  createEmployeeSchema,
  giveAdvanceSchema,
  paySalaryBulkSchema,
  paySalaryRowSchema,
  saveDailyAttendanceSchema,
  updateEmployeeSchema,
} from "@/lib/validations/employee";

export async function createEmployeeAction(
  rawInput: unknown,
): Promise<{ error?: string; id?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = createEmployeeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    const res = await createEmployee(parsed.data, user.id);
    revalidatePath("/employees");
    revalidatePath("/employees/attendance");
    revalidatePath("/employees/salary");
    return { id: res.id };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "কর্মচারী যোগ করতে সমস্যা হয়েছে",
    };
  }
}

export async function updateEmployeeAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = updateEmployeeSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "তথ্য সঠিকভাবে পূরণ করুন",
    };
  }

  try {
    await updateEmployee(parsed.data, user.id);
    revalidatePath("/employees");
    revalidatePath(`/employees/${parsed.data.id}`);
    revalidatePath("/employees/attendance");
    revalidatePath("/employees/salary");
    revalidatePath("/me");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "কর্মচারীর তথ্য আপডেট করতে সমস্যা হয়েছে",
    };
  }
}

export async function toggleEmployeeActiveAction(
  id: string,
  isActive: boolean,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  try {
    await toggleEmployeeActive(id, isActive, user.id);
    revalidatePath("/employees");
    revalidatePath(`/employees/${id}`);
    revalidatePath("/employees/attendance");
    revalidatePath("/employees/salary");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "স্ট্যাটাস পরিবর্তন করা যায়নি",
    };
  }
}

export async function saveDailyAttendanceAction(
  rawInput: unknown,
): Promise<{ error?: string; savedCount?: number }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = saveDailyAttendanceSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "হাজিরার তথ্য সঠিক নয়",
    };
  }

  try {
    const res = await saveDailyAttendance(parsed.data, user.id);
    revalidatePath("/employees/attendance");
    revalidatePath("/employees/salary");
    revalidatePath("/employees");
    revalidatePath("/me");
    return { savedCount: res.savedCount };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "হাজিরা সংরক্ষণ করতে সমস্যা হয়েছে",
    };
  }
}

export async function giveEmployeeAdvanceAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = giveAdvanceSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "অগ্রিমের তথ্য সঠিক নয়",
    };
  }

  try {
    await giveEmployeeAdvance(parsed.data, user.id);
    revalidatePath("/employees");
    revalidatePath(`/employees/${parsed.data.employeeId}`);
    revalidatePath("/employees/salary");
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    revalidatePath("/me");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "অগ্রিম প্রদান করতে সমস্যা হয়েছে",
    };
  }
}

export async function payEmployeeSalaryAction(
  rawInput: unknown,
): Promise<{ error?: string; slip?: SalarySlipData }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = paySalaryRowSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "বেতনের তথ্য সঠিক নয়",
    };
  }

  try {
    const slip = await payEmployeeSalary(parsed.data, {
      id: user.id,
      name: user.name,
    });
    revalidatePath("/employees/salary");
    revalidatePath("/employees");
    revalidatePath(`/employees/${parsed.data.employeeId}`);
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    revalidatePath("/me");
    return { slip };
  } catch (err) {
    return {
      error:
        err instanceof Error
          ? err.message
          : "বেতন পরিশোধ করতে সমস্যা হয়েছে",
    };
  }
}

export async function paySalaryBulkAction(
  rawInput: unknown,
): Promise<{ error?: string; paidCount?: number }> {
  const user = await requireRole("OWNER", "MANAGER");
  const parsed = paySalaryBulkSchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "বেতনের তথ্য সঠিক নয়",
    };
  }

  let paidCount = 0;
  try {
    for (const row of parsed.data.rows) {
      await payEmployeeSalary(
        {
          employeeId: row.employeeId,
          month: parsed.data.month,
          accountId: parsed.data.accountId,
          bonus: row.bonus,
          otherDeduction: row.otherDeduction,
          advanceAdjusted: row.advanceAdjusted,
          note: row.note,
        },
        { id: user.id, name: user.name },
      );
      paidCount++;
    }
    revalidatePath("/employees/salary");
    revalidatePath("/employees");
    revalidatePath("/accounts");
    revalidatePath(`/accounts/${parsed.data.accountId}`);
    revalidatePath("/me");
    return { paidCount };
  } catch (err) {
    revalidatePath("/employees/salary");
    revalidatePath("/employees");
    revalidatePath("/accounts");
    return {
      error:
        err instanceof Error
          ? err.message
          : "বেতন পরিশোধ করতে সমস্যা হয়েছে",
      paidCount,
    };
  }
}

export async function cancelSalaryPaymentAction(
  rawInput: unknown,
): Promise<{ error?: string }> {
  const user = await requireRole("OWNER");
  const parsed = cancelSalarySchema.safeParse(rawInput);
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "বাতিলের কারণ লিখুন",
    };
  }

  try {
    await cancelSalaryPayment(parsed.data, user.id);
    revalidatePath("/employees/salary");
    revalidatePath("/employees");
    revalidatePath("/accounts");
    revalidatePath("/me");
    return {};
  } catch (err) {
    return {
      error:
        err instanceof Error ? err.message : "বেতন বাতিল করতে সমস্যা হয়েছে",
    };
  }
}
