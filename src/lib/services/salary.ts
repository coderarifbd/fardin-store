import Decimal from "decimal.js";
import { formatInTimeZone } from "date-fns-tz";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import {
  add,
  div,
  mul,
  round2,
  sub,
  type DecimalInput,
} from "@/lib/money";
import {
  getDaysInYearMonth,
  ymdToUtcDate,
} from "@/lib/services/attendance";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  CancelSalaryInput,
  PaySalaryRowInput,
} from "@/lib/validations/employee";

export interface SalaryCalculationResult {
  basic: Decimal;
  autoDeduction: Decimal;
  otherDeduction: Decimal;
  totalDeduction: Decimal;
  bonus: Decimal;
  advanceAdjusted: Decimal;
  /** Full salary expense for profit reports = basic + bonus - totalDeduction */
  salaryExpense: Decimal;
  /** Cash/Bank payout = basic + bonus - totalDeduction - advanceAdjusted */
  netPayable: Decimal;
}

/**
 * Pure salary math helper (uses decimal.js):
 * - autoDeduction = round2((basic / daysInMonth) * (absentDays + halfDays * 0.5))
 * - totalDeduction = round2(autoDeduction + otherDeduction)
 * - salaryExpense (for P&L reports) = round2(basic + bonus - totalDeduction)
 *   NOTE: Full salary cost is counted as expense in profit reports even if part
 *   was paid earlier as an advance.
 * - netPayable = round2(salaryExpense - advanceAdjusted)
 */
export function computeMonthlySalary(params: {
  basic: DecimalInput;
  daysInMonth: number;
  absentDays: number;
  halfDays: number;
  bonus?: DecimalInput;
  otherDeduction?: DecimalInput;
  advanceAdjusted?: DecimalInput;
}): SalaryCalculationResult {
  const basic = round2(params.basic);
  const bonus = round2(params.bonus ?? 0);
  const otherDeduction = round2(params.otherDeduction ?? 0);
  const advanceAdjusted = round2(params.advanceAdjusted ?? 0);

  const perDay = div(basic, params.daysInMonth);
  const absentUnits = add(params.absentDays, mul(params.halfDays, "0.5"));
  const autoDeduction = round2(mul(perDay, absentUnits));
  const totalDeduction = round2(add(autoDeduction, otherDeduction));
  const salaryExpense = round2(sub(add(basic, bonus), totalDeduction));
  const netPayable = round2(sub(salaryExpense, advanceAdjusted));

  return {
    basic,
    autoDeduction,
    otherDeduction,
    totalDeduction,
    bonus,
    advanceAdjusted,
    salaryExpense,
    netPayable,
  };
}

export interface SalarySlipData {
  id: string;
  employeeId: string;
  employeeName: string;
  employeePhone: string | null;
  employeeDesignation: string | null;
  month: string;
  daysInMonth: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  leaveDays: number;
  basic: string;
  bonus: string;
  deduction: string;
  advanceAdjusted: string;
  netPaid: string;
  accountName: string;
  paidAt: string;
  note: string | null;
  createdByName: string;
}

export async function payEmployeeSalary(
  input: PaySalaryRowInput,
  actor: { id: string; name: string },
  prismaClient: typeof db = db,
): Promise<SalarySlipData> {
  const paidAt = dhakaNow();
  const daysInMonth = getDaysInYearMonth(input.month);
  const startDate = ymdToUtcDate(`${input.month}-01`);
  const endDate = ymdToUtcDate(
    `${input.month}-${String(daysInMonth).padStart(2, "0")}`,
  );
  const monthEndYmd = `${input.month}-${String(daysInMonth).padStart(2, "0")}`;

  return prismaClient.$transaction(async (tx) => {
    const [employee, account, existingPosted] = await Promise.all([
      tx.employee.findUnique({
        where: { id: input.employeeId },
        select: {
          id: true,
          name: true,
          phone: true,
          designation: true,
          joinDate: true,
          monthlySalary: true,
          isActive: true,
        },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, name: true, balance: true, isActive: true },
      }),
      tx.salaryPayment.findFirst({
        where: {
          employeeId: input.employeeId,
          month: input.month,
          status: "POSTED",
        },
        select: { id: true },
      }),
    ]);

    if (!employee || !employee.isActive) {
      throw new Error("কর্মচারী পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (existingPosted) {
      throw new Error(
        `"${employee.name}" এর ${input.month} মাসের বেতন ইতিমধ্যে পরিশোধ করা হয়েছে`,
      );
    }

    const joinYmd = formatInTimeZone(employee.joinDate, DHAKA_TZ, "yyyy-MM-dd");
    if (joinYmd > monthEndYmd) {
      throw new Error(
        `"${employee.name}" এই মাসের পরে যোগদান করেছেন (${joinYmd})`,
      );
    }

    // Load attendance for that month
    const attendances = await tx.attendance.findMany({
      where: {
        employeeId: employee.id,
        date: { gte: startDate, lte: endDate },
      },
      select: { status: true },
    });

    let presentDays = 0;
    let absentDays = 0;
    let halfDays = 0;
    let leaveDays = 0;
    for (const a of attendances) {
      if (a.status === "PRESENT") presentDays++;
      else if (a.status === "ABSENT") absentDays++;
      else if (a.status === "HALF_DAY") halfDays++;
      else if (a.status === "LEAVE") leaveDays++;
    }

    // Load unsettled advances FIFO (oldest first)
    const openAdvances = await tx.employeeAdvance.findMany({
      where: {
        employeeId: employee.id,
        isSettled: false,
      },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });

    const totalOutstandingAdvance = round2(
      openAdvances.reduce((acc, adv) => {
        const rem = Decimal.max(0, round2(sub(adv.amount, adv.settledAmount)));
        return add(acc, rem);
      }, new Decimal(0)),
    );

    const requestedAdvanceAdj = round2(input.advanceAdjusted || "0");
    if (requestedAdvanceAdj.lt(0)) {
      throw new Error("অগ্রিম কর্তন নেগেটিভ হতে পারবে না");
    }
    if (requestedAdvanceAdj.gt(totalOutstandingAdvance)) {
      throw new Error(
        `অগ্রিম কর্তন মোট বকেয়া অগ্রিম (৳${totalOutstandingAdvance.toFixed(2)}) এর চেয়ে বেশি হতে পারবে না`,
      );
    }

    const calc = computeMonthlySalary({
      basic: employee.monthlySalary,
      daysInMonth,
      absentDays,
      halfDays,
      bonus: input.bonus || "0",
      otherDeduction: input.otherDeduction || "0",
      advanceAdjusted: requestedAdvanceAdj,
    });

    if (calc.netPayable.lt(0)) {
      throw new Error(
        "নিট প্রদেয় বেতন নেগেটিভ হতে পারবে না — কর্তন বা অগ্রিম সমন্বয়ের পরিমাণ কমান",
      );
    }

    const noteText = input.note?.trim() || null;

    // 1) Create SalaryPayment
    const salaryPayment = await tx.salaryPayment.create({
      data: {
        employeeId: employee.id,
        month: input.month,
        basic: calc.basic.toFixed(2),
        bonus: calc.bonus.toFixed(2),
        deduction: calc.totalDeduction.toFixed(2),
        advanceAdjusted: calc.advanceAdjusted.toFixed(2),
        netPaid: calc.netPayable.toFixed(2),
        presentDays,
        absentDays,
        halfDays,
        leaveDays,
        accountId: account.id,
        paidAt,
        status: "POSTED",
        note: noteText,
        createdById: actor.id,
      },
    });

    // 2) Settle advances FIFO (supporting partial settlement) & record SalaryAdvanceAdjustments
    let remainingToAdjust = calc.advanceAdjusted;
    const adjustmentRecords: Array<{
      salaryPaymentId: string;
      employeeAdvanceId: string;
      amount: string;
    }> = [];

    for (const adv of openAdvances) {
      if (remainingToAdjust.lte(0)) break;
      const advAmount = round2(adv.amount);
      const alreadySettled = round2(adv.settledAmount);
      const advRemaining = Decimal.max(0, round2(sub(advAmount, alreadySettled)));
      if (advRemaining.lte(0)) continue;

      const adjustNow = Decimal.min(remainingToAdjust, advRemaining);
      const nextSettled = round2(add(alreadySettled, adjustNow));
      const nowSettled = nextSettled.gte(advAmount);

      await tx.employeeAdvance.update({
        where: { id: adv.id },
        data: {
          settledAmount: nextSettled.toFixed(2),
          isSettled: nowSettled,
        },
      });

      adjustmentRecords.push({
        salaryPaymentId: salaryPayment.id,
        employeeAdvanceId: adv.id,
        amount: adjustNow.toFixed(2),
      });

      remainingToAdjust = round2(sub(remainingToAdjust, adjustNow));
    }

    if (adjustmentRecords.length > 0) {
      await tx.salaryAdvanceAdjustment.createMany({
        data: adjustmentRecords,
      });
    }

    // 3) Create Transaction OUT (category SALARY) for netPaid & deduct account balance
    if (calc.netPayable.gt(0)) {
      const nextBalance = round2(sub(account.balance, calc.netPayable));
      await tx.account.update({
        where: { id: account.id },
        data: { balance: nextBalance.toFixed(2) },
      });

      await tx.transaction.create({
        data: {
          accountId: account.id,
          date: paidAt,
          direction: "OUT",
          amount: calc.netPayable.toFixed(2),
          category: "SALARY",
          status: "POSTED",
          refType: "SALARY",
          refId: salaryPayment.id,
          partyType: null,
          partyId: null,
          note: noteText
            ? `বেতন ${input.month} (${employee.name}) — ${noteText}`
            : `বেতন ${input.month} (${employee.name})`,
          createdById: actor.id,
        },
      });
    }

    // 4) Audit log
    await writeAuditLog(tx, {
      userId: actor.id,
      action: "SALARY_PAY",
      entity: "SalaryPayment",
      entityId: salaryPayment.id,
      after: {
        employeeId: employee.id,
        employeeName: employee.name,
        month: input.month,
        basic: calc.basic.toFixed(2),
        bonus: calc.bonus.toFixed(2),
        deduction: calc.totalDeduction.toFixed(2),
        advanceAdjusted: calc.advanceAdjusted.toFixed(2),
        netPaid: calc.netPayable.toFixed(2),
        accountId: account.id,
      },
    });

    return {
      id: salaryPayment.id,
      employeeId: employee.id,
      employeeName: employee.name,
      employeePhone: employee.phone,
      employeeDesignation: employee.designation,
      month: input.month,
      daysInMonth,
      presentDays,
      absentDays,
      halfDays,
      leaveDays,
      basic: calc.basic.toFixed(2),
      bonus: calc.bonus.toFixed(2),
      deduction: calc.totalDeduction.toFixed(2),
      advanceAdjusted: calc.advanceAdjusted.toFixed(2),
      netPaid: calc.netPayable.toFixed(2),
      accountName: account.name,
      paidAt: paidAt.toISOString(),
      note: noteText,
      createdByName: actor.name,
    };
  });
}

export async function cancelSalaryPayment(
  input: CancelSalaryInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("বাতিলের কারণ লিখুন");
  }

  const now = dhakaNow();

  await prismaClient.$transaction(async (tx) => {
    const payment = await tx.salaryPayment.findUnique({
      where: { id: input.salaryPaymentId },
      include: {
        account: { select: { id: true, balance: true } },
        advanceAdjustments: true,
      },
    });

    if (!payment) {
      throw new Error("বেতন এন্ট্রি পাওয়া যায়নি");
    }
    if (payment.status === "CANCELLED") {
      throw new Error("এই বেতন এন্ট্রিটি ইতিমধ্যে বাতিল করা হয়েছে");
    }

    const netPaid = round2(payment.netPaid);

    // 1) Mark SalaryPayment CANCELLED
    await tx.salaryPayment.update({
      where: { id: payment.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: reason,
      },
    });

    // 2) Cancel linked Transaction & restore account balance
    if (netPaid.gt(0)) {
      await tx.transaction.updateMany({
        where: {
          refType: "SALARY",
          refId: payment.id,
          status: "POSTED",
        },
        data: {
          status: "CANCELLED",
          cancelledAt: now,
          cancelReason: reason,
        },
      });

      const restoredBalance = round2(add(payment.account.balance, netPaid));
      await tx.account.update({
        where: { id: payment.accountId },
        data: { balance: restoredBalance.toFixed(2) },
      });
    }

    // 3) Restore adjusted employee advances
    for (const adj of payment.advanceAdjustments) {
      const adv = await tx.employeeAdvance.findUnique({
        where: { id: adj.employeeAdvanceId },
        select: { id: true, amount: true, settledAmount: true },
      });
      if (!adv) continue;

      const nextSettled = Decimal.max(
        0,
        round2(sub(adv.settledAmount, adj.amount)),
      );
      const stillSettled = nextSettled.gte(round2(adv.amount));

      await tx.employeeAdvance.update({
        where: { id: adv.id },
        data: {
          settledAmount: nextSettled.toFixed(2),
          isSettled: stillSettled,
        },
      });
    }

    // 4) Audit log
    await writeAuditLog(tx, {
      userId: actorId,
      action: "SALARY_CANCEL",
      entity: "SalaryPayment",
      entityId: payment.id,
      before: {
        status: payment.status,
        month: payment.month,
        netPaid: netPaid.toFixed(2),
        advanceAdjusted: round2(payment.advanceAdjusted).toFixed(2),
      },
      after: {
        status: "CANCELLED",
        reason,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Monthly Salary Sheet Query (/employees/salary)
// ---------------------------------------------------------------------------

export interface SalarySheetEmployeeRow {
  employeeId: string;
  name: string;
  phone: string | null;
  designation: string | null;
  joinDateYmd: string;
  basic: string;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  leaveDays: number;
  autoDeduction: string;
  outstandingAdvance: string;
  paidPayment: SalarySlipData | null;
}

export interface MonthlySalarySheetData {
  month: string;
  daysInMonth: number;
  accounts: Array<{ id: string; name: string; balance: string }>;
  rows: SalarySheetEmployeeRow[];
  totalBasic: string;
  totalPaidNet: string;
  paidCount: number;
}

export async function getMonthlySalarySheet(
  month: string,
): Promise<MonthlySalarySheetData> {
  const daysInMonth = getDaysInYearMonth(month);
  const startDate = ymdToUtcDate(`${month}-01`);
  const endDate = ymdToUtcDate(
    `${month}-${String(daysInMonth).padStart(2, "0")}`,
  );
  const monthEndYmd = `${month}-${String(daysInMonth).padStart(2, "0")}`;

  const [employees, attendances, postedPayments, accounts] = await Promise.all([
    db.employee.findMany({
      where: { isActive: true },
      include: {
        advances: {
          where: { isSettled: false },
          select: { amount: true, settledAmount: true },
        },
      },
      orderBy: { name: "asc" },
    }),
    db.attendance.findMany({
      where: { date: { gte: startDate, lte: endDate } },
      select: { employeeId: true, status: true },
    }),
    db.salaryPayment.findMany({
      where: { month, status: "POSTED" },
      include: {
        employee: { select: { name: true, phone: true, designation: true } },
        account: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true, balance: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
  ]);

  const attByEmp = new Map<
    string,
    { present: number; absent: number; half: number; leave: number }
  >();
  for (const a of attendances) {
    const cur = attByEmp.get(a.employeeId) ?? {
      present: 0,
      absent: 0,
      half: 0,
      leave: 0,
    };
    if (a.status === "PRESENT") cur.present++;
    else if (a.status === "ABSENT") cur.absent++;
    else if (a.status === "HALF_DAY") cur.half++;
    else if (a.status === "LEAVE") cur.leave++;
    attByEmp.set(a.employeeId, cur);
  }

  const paidByEmp = new Map<string, SalarySlipData>();
  let totalPaidNet = new Decimal(0);
  for (const p of postedPayments) {
    totalPaidNet = add(totalPaidNet, p.netPaid);
    paidByEmp.set(p.employeeId, {
      id: p.id,
      employeeId: p.employeeId,
      employeeName: p.employee.name,
      employeePhone: p.employee.phone,
      employeeDesignation: p.employee.designation,
      month: p.month,
      daysInMonth,
      presentDays: p.presentDays,
      absentDays: p.absentDays,
      halfDays: p.halfDays,
      leaveDays: p.leaveDays,
      basic: round2(p.basic).toFixed(2),
      bonus: round2(p.bonus).toFixed(2),
      deduction: round2(p.deduction).toFixed(2),
      advanceAdjusted: round2(p.advanceAdjusted).toFixed(2),
      netPaid: round2(p.netPaid).toFixed(2),
      accountName: p.account.name,
      paidAt: p.paidAt.toISOString(),
      note: p.note,
      createdByName: p.createdBy?.name ?? "—",
    });
  }

  let totalBasic = new Decimal(0);
  const rows: SalarySheetEmployeeRow[] = [];

  for (const emp of employees) {
    const joinDateYmd = formatInTimeZone(emp.joinDate, DHAKA_TZ, "yyyy-MM-dd");
    // Only employees who joined on or before this month
    if (joinDateYmd > monthEndYmd) continue;

    const att = attByEmp.get(emp.id) ?? {
      present: 0,
      absent: 0,
      half: 0,
      leave: 0,
    };
    const calc = computeMonthlySalary({
      basic: emp.monthlySalary,
      daysInMonth,
      absentDays: att.absent,
      halfDays: att.half,
    });

    const outstandingAdvance = round2(
      emp.advances.reduce((acc, adv) => {
        const rem = Decimal.max(0, round2(sub(adv.amount, adv.settledAmount)));
        return add(acc, rem);
      }, new Decimal(0)),
    );

    totalBasic = add(totalBasic, emp.monthlySalary);

    rows.push({
      employeeId: emp.id,
      name: emp.name,
      phone: emp.phone,
      designation: emp.designation,
      joinDateYmd,
      basic: round2(emp.monthlySalary).toFixed(2),
      presentDays: att.present,
      absentDays: att.absent,
      halfDays: att.half,
      leaveDays: att.leave,
      autoDeduction: calc.autoDeduction.toFixed(2),
      outstandingAdvance: outstandingAdvance.toFixed(2),
      paidPayment: paidByEmp.get(emp.id) ?? null,
    });
  }

  return {
    month,
    daysInMonth,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      balance: round2(a.balance).toFixed(2),
    })),
    rows,
    totalBasic: round2(totalBasic).toFixed(2),
    totalPaidNet: round2(totalPaidNet).toFixed(2),
    paidCount: paidByEmp.size,
  };
}
