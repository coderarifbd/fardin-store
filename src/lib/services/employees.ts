import Decimal from "decimal.js";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { add, round2, sub } from "@/lib/money";
import { rankEntityMatches } from "@/lib/search-utils";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  CreateEmployeeInput,
  GiveAdvanceInput,
  UpdateEmployeeInput,
} from "@/lib/validations/employee";

function parseDhakaDateYmd(ymd: string): Date {
  return fromZonedTime(`${ymd}T12:00:00.000`, DHAKA_TZ);
}

export interface EmployeeListItem {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  designation: string | null;
  joinDate: string;
  joinDateYmd: string;
  monthlySalary: string;
  isActive: boolean;
  userId: string | null;
  userName: string | null;
  outstandingAdvance: string;
}

export interface LinkableUserOption {
  id: string;
  name: string;
  phone: string;
  role: string;
  linkedEmployeeId: string | null;
}

export async function listEmployees(options?: {
  showInactive?: boolean;
  search?: string;
}): Promise<{
  items: EmployeeListItem[];
  users: LinkableUserOption[];
  accounts: Array<{ id: string; name: string; balance: string }>;
  totalMonthlySalary: string;
  totalOutstandingAdvance: string;
}> {
  const [employees, users, accounts] = await Promise.all([
    db.employee.findMany({
      where: options?.showInactive ? {} : { isActive: true },
      include: {
        user: { select: { id: true, name: true } },
        advances: {
          where: { isSettled: false },
          select: { amount: true, settledAmount: true },
        },
      },
      orderBy: [{ isActive: "desc" }, { name: "asc" }],
    }),
    db.user.findMany({
      where: { isActive: true },
      select: {
        id: true,
        name: true,
        phone: true,
        role: true,
        employee: { select: { id: true } },
      },
      orderBy: { name: "asc" },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true, balance: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
  ]);

  const q = options?.search?.trim() ?? "";
  let totalSalary = new Decimal(0);
  let totalAdvance = new Decimal(0);

  const matchedEmployees = q
    ? rankEntityMatches(
        employees,
        (e) => ({
          primary: e.name,
          code: e.phone,
          secondary: [e.designation, e.address],
        }),
        q,
      )
    : employees;

  const items: EmployeeListItem[] = matchedEmployees.map((e) => {
      const outstanding = e.advances.reduce((acc, adv) => {
        const rem = Decimal.max(0, round2(sub(adv.amount, adv.settledAmount)));
        return add(acc, rem);
      }, new Decimal(0));

      if (e.isActive) {
        totalSalary = add(totalSalary, e.monthlySalary);
        totalAdvance = add(totalAdvance, outstanding);
      }

      return {
        id: e.id,
        name: e.name,
        phone: e.phone,
        address: e.address,
        designation: e.designation,
        joinDate: e.joinDate.toISOString(),
        joinDateYmd: formatInTimeZone(e.joinDate, DHAKA_TZ, "yyyy-MM-dd"),
        monthlySalary: round2(e.monthlySalary).toFixed(2),
        isActive: e.isActive,
        userId: e.userId,
        userName: e.user?.name ?? null,
        outstandingAdvance: round2(outstanding).toFixed(2),
      };
    });

  return {
    items,
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      phone: u.phone,
      role: u.role,
      linkedEmployeeId: u.employee?.id ?? null,
    })),
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      balance: round2(a.balance).toFixed(2),
    })),
    totalMonthlySalary: round2(totalSalary).toFixed(2),
    totalOutstandingAdvance: round2(totalAdvance).toFixed(2),
  };
}

export async function createEmployee(
  input: CreateEmployeeInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string }> {
  const joinDate = parseDhakaDateYmd(input.joinDate);
  const salary = round2(input.monthlySalary);
  const userId = input.userId?.trim() || null;

  return prismaClient.$transaction(async (tx) => {
    if (userId) {
      const linked = await tx.employee.findUnique({
        where: { userId },
        select: { id: true, name: true },
      });
      if (linked) {
        throw new Error(
          `এই ইউজার অ্যাকাউন্টটি ইতিমধ্যে "${linked.name}" এর সাথে যুক্ত আছে`,
        );
      }
    }

    const emp = await tx.employee.create({
      data: {
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        designation: input.designation?.trim() || null,
        joinDate,
        monthlySalary: salary.toFixed(2),
        userId,
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EMPLOYEE_CREATE",
      entity: "Employee",
      entityId: emp.id,
      after: {
        name: emp.name,
        designation: emp.designation,
        monthlySalary: salary.toFixed(2),
        joinDate: input.joinDate,
        userId,
      },
    });

    return { id: emp.id };
  });
}

export async function updateEmployee(
  input: UpdateEmployeeInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const joinDate = parseDhakaDateYmd(input.joinDate);
  const salary = round2(input.monthlySalary);
  const userId = input.userId?.trim() || null;

  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.employee.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new Error("কর্মচারী পাওয়া যায়নি");
    }

    if (userId && userId !== existing.userId) {
      const linked = await tx.employee.findUnique({
        where: { userId },
        select: { id: true, name: true },
      });
      if (linked && linked.id !== existing.id) {
        throw new Error(
          `এই ইউজার অ্যাকাউন্টটি ইতিমধ্যে "${linked.name}" এর সাথে যুক্ত আছে`,
        );
      }
    }

    await tx.employee.update({
      where: { id: input.id },
      data: {
        name: input.name.trim(),
        phone: input.phone?.trim() || null,
        address: input.address?.trim() || null,
        designation: input.designation?.trim() || null,
        joinDate,
        monthlySalary: salary.toFixed(2),
        userId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EMPLOYEE_UPDATE",
      entity: "Employee",
      entityId: input.id,
      before: {
        name: existing.name,
        monthlySalary: existing.monthlySalary.toFixed(2),
        userId: existing.userId,
      },
      after: {
        name: input.name.trim(),
        monthlySalary: salary.toFixed(2),
        userId,
      },
    });
  });
}

export async function toggleEmployeeActive(
  id: string,
  isActive: boolean,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.employee.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("কর্মচারী পাওয়া যায়নি");
    }

    await tx.employee.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive ? "EMPLOYEE_ACTIVATE" : "EMPLOYEE_DEACTIVATE",
      entity: "Employee",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

// ---------------------------------------------------------------------------
// Employee Advances (অগ্রিম)
// ---------------------------------------------------------------------------

/**
 * Give an advance to an employee.
 * Advances are NOT an operating expense (they are money owed back by the employee
 * until adjusted against monthly salary).
 */
export async function giveEmployeeAdvance(
  input: GiveAdvanceInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ advanceId: string; accountBalanceAfter: string }> {
  const amount = round2(input.amount);
  if (amount.lte(0)) {
    throw new Error("অগ্রিমের পরিমাণ শূন্যের বেশি হতে হবে");
  }
  const date = parseDhakaDateYmd(input.date);

  return prismaClient.$transaction(async (tx) => {
    const [employee, account] = await Promise.all([
      tx.employee.findUnique({
        where: { id: input.employeeId },
        select: { id: true, name: true, isActive: true },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, name: true, balance: true, isActive: true },
      }),
    ]);

    if (!employee || !employee.isActive) {
      throw new Error("কর্মচারী পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const noteText = input.note?.trim() || null;

    const advance = await tx.employeeAdvance.create({
      data: {
        employeeId: employee.id,
        date,
        amount: amount.toFixed(2),
        settledAmount: "0.00",
        accountId: account.id,
        isSettled: false,
        note: noteText,
      },
    });

    const nextBalance = round2(sub(account.balance, amount));
    await tx.account.update({
      where: { id: account.id },
      data: { balance: nextBalance.toFixed(2) },
    });

    await tx.transaction.create({
      data: {
        accountId: account.id,
        date,
        direction: "OUT",
        amount: amount.toFixed(2),
        category: "ADVANCE",
        status: "POSTED",
        refType: "EMPLOYEE_ADVANCE",
        refId: advance.id,
        partyType: null,
        partyId: null,
        note: noteText
          ? `কর্মচারী অগ্রিম (${employee.name}) — ${noteText}`
          : `কর্মচারী অগ্রিম (${employee.name})`,
        createdById: actorId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EMPLOYEE_ADVANCE_CREATE",
      entity: "EmployeeAdvance",
      entityId: advance.id,
      after: {
        employeeId: employee.id,
        employeeName: employee.name,
        accountId: account.id,
        amount: amount.toFixed(2),
        note: noteText,
      },
    });

    return {
      advanceId: advance.id,
      accountBalanceAfter: nextBalance.toFixed(2),
    };
  });
}

// ---------------------------------------------------------------------------
// Employee Detail Query (/employees/[id] and /me)
// ---------------------------------------------------------------------------

export interface EmployeeAdvanceRow {
  id: string;
  date: string;
  amount: string;
  settledAmount: string;
  remainingAmount: string;
  isSettled: boolean;
  accountName: string;
  note: string | null;
}

export interface EmployeeSalaryHistoryRow {
  id: string;
  month: string;
  basic: string;
  bonus: string;
  deduction: string;
  advanceAdjusted: string;
  netPaid: string;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  leaveDays: number;
  accountName: string;
  paidAt: string;
  status: "POSTED" | "CANCELLED" | "DRAFT";
  cancelReason: string | null;
  note: string | null;
}

export interface EmployeeDetailData {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  designation: string | null;
  joinDate: string;
  joinDateYmd: string;
  monthlySalary: string;
  isActive: boolean;
  userId: string | null;
  userName: string | null;
  outstandingAdvance: string;
  advances: EmployeeAdvanceRow[];
  salaries: EmployeeSalaryHistoryRow[];
}

export async function getEmployeeDetail(
  id: string,
): Promise<EmployeeDetailData | null> {
  const emp = await db.employee.findUnique({
    where: { id },
    include: {
      user: { select: { name: true } },
      advances: {
        include: { account: { select: { name: true } } },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      },
      salaryPayments: {
        include: { account: { select: { name: true } } },
        orderBy: [{ month: "desc" }, { paidAt: "desc" }],
      },
    },
  });

  if (!emp) return null;

  let outstanding = new Decimal(0);
  const advances: EmployeeAdvanceRow[] = emp.advances.map((a) => {
    const rem = Decimal.max(0, round2(sub(a.amount, a.settledAmount)));
    if (!a.isSettled) outstanding = add(outstanding, rem);
    return {
      id: a.id,
      date: a.date.toISOString(),
      amount: round2(a.amount).toFixed(2),
      settledAmount: round2(a.settledAmount).toFixed(2),
      remainingAmount: rem.toFixed(2),
      isSettled: a.isSettled,
      accountName: a.account.name,
      note: a.note,
    };
  });

  const salaries: EmployeeSalaryHistoryRow[] = emp.salaryPayments.map((s) => ({
    id: s.id,
    month: s.month,
    basic: round2(s.basic).toFixed(2),
    bonus: round2(s.bonus).toFixed(2),
    deduction: round2(s.deduction).toFixed(2),
    advanceAdjusted: round2(s.advanceAdjusted).toFixed(2),
    netPaid: round2(s.netPaid).toFixed(2),
    presentDays: s.presentDays,
    absentDays: s.absentDays,
    halfDays: s.halfDays,
    leaveDays: s.leaveDays,
    accountName: s.account.name,
    paidAt: s.paidAt.toISOString(),
    status: s.status,
    cancelReason: s.cancelReason,
    note: s.note,
  }));

  void dhakaNow;

  return {
    id: emp.id,
    name: emp.name,
    phone: emp.phone,
    address: emp.address,
    designation: emp.designation,
    joinDate: emp.joinDate.toISOString(),
    joinDateYmd: formatInTimeZone(emp.joinDate, DHAKA_TZ, "yyyy-MM-dd"),
    monthlySalary: round2(emp.monthlySalary).toFixed(2),
    isActive: emp.isActive,
    userId: emp.userId,
    userName: emp.user?.name ?? null,
    outstandingAdvance: round2(outstanding).toFixed(2),
    advances,
    salaries,
  };
}

export async function getEmployeeByUserId(
  userId: string,
): Promise<EmployeeDetailData | null> {
  const emp = await db.employee.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (!emp) return null;
  return getEmployeeDetail(emp.id);
}
