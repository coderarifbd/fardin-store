import { describe, expect, it, vi } from "vitest";
import { formatInTimeZone } from "date-fns-tz";
import type { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { saveDailyAttendance } from "@/lib/services/attendance";
import { giveEmployeeAdvance } from "@/lib/services/employees";
import {
  cancelSalaryPayment,
  computeMonthlySalary,
  payEmployeeSalary,
} from "@/lib/services/salary";

function createEmployeePayrollMockDb(options?: {
  cashBalance?: string;
  monthlySalary?: string;
  joinDateIso?: string;
  attendances?: Array<{ date: Date; status: "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE" }>;
}) {
  const state = {
    employee: {
      id: "emp-1",
      name: "রহিম উদ্দিন",
      phone: "01711111111",
      designation: "সেলসম্যান",
      joinDate: new Date(options?.joinDateIso ?? "2026-01-01T06:00:00.000Z"),
      monthlySalary: options?.monthlySalary ?? "12000.00",
      isActive: true,
    },
    accounts: new Map([
      [
        "acc-cash",
        {
          id: "acc-cash",
          name: "ক্যাশ",
          type: "CASH" as const,
          balance: options?.cashBalance ?? "20000.00",
          isActive: true,
        },
      ],
    ]),
    attendances: [...(options?.attendances ?? [])] as Array<{
      employeeId?: string;
      date: Date;
      status: "PRESENT" | "ABSENT" | "HALF_DAY" | "LEAVE";
    }>,
    advances: [] as Array<{
      id: string;
      employeeId: string;
      date: Date;
      amount: string;
      settledAmount: string;
      accountId: string;
      isSettled: boolean;
      note: string | null;
    }>,
    salaryPayments: [] as Array<{
      id: string;
      employeeId: string;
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
      accountId: string;
      paidAt: Date;
      status: "POSTED" | "CANCELLED";
      cancelledAt?: Date | null;
      cancelReason?: string | null;
      note: string | null;
      createdById: string | null;
    }>,
    advanceAdjustments: [] as Array<{
      id: string;
      salaryPaymentId: string;
      employeeAdvanceId: string;
      amount: string;
    }>,
    transactions: [] as Array<{
      id: string;
      accountId: string;
      date: Date;
      direction: "IN" | "OUT";
      amount: string;
      category: string;
      status: "POSTED" | "CANCELLED";
      refType: string | null;
      refId: string | null;
      partyType: string | null;
      partyId: string | null;
      note: string | null;
    }>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  let seq = 1;

  const mockTx = {
    employee: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return where.id === state.employee.id ? state.employee : null;
      }),
      findMany: vi.fn().mockImplementation(async () => [state.employee]),
    },
    account: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.accounts.get(where.id) ?? null;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const acc = state.accounts.get(where.id);
        if (acc && data.balance !== undefined) acc.balance = data.balance;
        return acc;
      }),
    },
    attendance: {
      findMany: vi.fn().mockImplementation(async () => state.attendances),
      upsert: vi.fn().mockImplementation(async ({ create }) => {
        state.attendances.push(create);
        return create;
      }),
    },
    employeeAdvance: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `adv-${seq++}`, ...data };
        state.advances.push(row);
        return row;
      }),
      findMany: vi.fn().mockImplementation(async ({ where } = {}) => {
        return state.advances.filter((a) => {
          if (where?.employeeId && a.employeeId !== where.employeeId) return false;
          if (where?.isSettled !== undefined && a.isSettled !== where.isSettled) {
            return false;
          }
          return true;
        });
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.advances.find((a) => a.id === where.id) ?? null;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const a = state.advances.find((x) => x.id === where.id);
        if (a) Object.assign(a, data);
        return a;
      }),
    },
    salaryPayment: {
      findFirst: vi.fn().mockImplementation(async ({ where }) => {
        return (
          state.salaryPayments.find((s) => {
            if (where?.employeeId && s.employeeId !== where.employeeId) return false;
            if (where?.month && s.month !== where.month) return false;
            if (where?.status && s.status !== where.status) return false;
            return true;
          }) ?? null
        );
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        const s = state.salaryPayments.find((x) => x.id === where.id);
        if (!s) return null;
        return {
          ...s,
          account: state.accounts.get(s.accountId),
          advanceAdjustments: state.advanceAdjustments.filter(
            (adj) => adj.salaryPaymentId === s.id,
          ),
        };
      }),
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `sal-${seq++}`, ...data };
        state.salaryPayments.push(row);
        return row;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const s = state.salaryPayments.find((x) => x.id === where.id);
        if (s) Object.assign(s, data);
        return s;
      }),
    },
    salaryAdvanceAdjustment: {
      createMany: vi.fn().mockImplementation(async ({ data }) => {
        for (const item of data) {
          state.advanceAdjustments.push({ id: `sadj-${seq++}`, ...item });
        }
        return { count: data.length };
      }),
    },
    transaction: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `txn-${seq++}`, ...data };
        state.transactions.push(row);
        return row;
      }),
      updateMany: vi.fn().mockImplementation(async ({ where, data }) => {
        let count = 0;
        for (const t of state.transactions) {
          if (where?.refType && t.refType !== where.refType) continue;
          if (where?.refId && t.refId !== where.refId) continue;
          if (where?.status && t.status !== where.status) continue;
          Object.assign(t, data);
          count++;
        }
        return { count };
      }),
    },
    auditLog: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        state.auditLogs.push(data);
        return { id: `audit-${seq++}`, ...data };
      }),
    },
  };

  const mockPrisma = {
    ...mockTx,
    $transaction: vi.fn().mockImplementation(async (fn) => fn(mockTx)),
  } as unknown as typeof db;

  return { state, mockPrisma };
}

describe("phase 11: employees, attendance, advances, and salary", () => {
  it("salary 12000, 30-day month, 2 absent, 1 half day -> deduction 1000, net 11000", () => {
    const calc = computeMonthlySalary({
      basic: "12000",
      daysInMonth: 30,
      absentDays: 2,
      halfDays: 1,
    });

    expect(calc.autoDeduction.toFixed(2)).toBe("1000.00");
    expect(calc.totalDeduction.toFixed(2)).toBe("1000.00");
    expect(calc.salaryExpense.toFixed(2)).toBe("11000.00");
    expect(calc.netPayable.toFixed(2)).toBe("11000.00");
  });

  it("advance 3000 -> Cash -3000; salary adjusts 2000 -> net reduced by 2000, outstanding advance 1000; duplicate month rejected; cancel restores Cash and advance", async () => {
    // 2026-11 has 30 days; seed 2 ABSENT and 1 HALF_DAY
    const { state, mockPrisma } = createEmployeePayrollMockDb({
      cashBalance: "20000.00",
      monthlySalary: "12000.00",
      attendances: [
        { date: new Date("2026-11-02T00:00:00.000Z"), status: "ABSENT" },
        { date: new Date("2026-11-03T00:00:00.000Z"), status: "ABSENT" },
        { date: new Date("2026-11-04T00:00:00.000Z"), status: "HALF_DAY" },
      ],
    });

    // 1) Give 3000 advance from Cash
    await giveEmployeeAdvance(
      {
        employeeId: "emp-1",
        accountId: "acc-cash",
        amount: "3000",
        date: "2026-11-10",
        note: "অগ্রিম",
      },
      "u-owner",
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("17000.00");
    expect(state.advances).toHaveLength(1);
    expect(state.advances[0]).toMatchObject({
      amount: "3000.00",
      settledAmount: "0.00",
      isSettled: false,
    });
    expect(state.transactions[0]).toMatchObject({
      direction: "OUT",
      category: "ADVANCE",
      partyType: null,
      refType: "EMPLOYEE_ADVANCE",
      amount: "3000.00",
    });

    // 2) Pay 2026-11 salary adjusting 2000 of the 3000 advance
    // basic 12000 - autoDeduction 1000 = 11000 salary expense; minus 2000 advance = 9000 netPaid
    const slip = await payEmployeeSalary(
      {
        employeeId: "emp-1",
        month: "2026-11",
        accountId: "acc-cash",
        bonus: "0",
        otherDeduction: "0",
        advanceAdjusted: "2000",
      },
      { id: "u-owner", name: "মালিক" },
      mockPrisma,
    );

    expect(slip.deduction).toBe("1000.00");
    expect(slip.advanceAdjusted).toBe("2000.00");
    expect(slip.netPaid).toBe("9000.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("8000.00");

    // Outstanding advance = 3000 - 2000 = 1000
    expect(state.advances[0].settledAmount).toBe("2000.00");
    expect(state.advances[0].isSettled).toBe(false);

    // 3) Paying the same month twice is rejected
    await expect(
      payEmployeeSalary(
        {
          employeeId: "emp-1",
          month: "2026-11",
          accountId: "acc-cash",
          bonus: "0",
          otherDeduction: "0",
          advanceAdjusted: "0",
        },
        { id: "u-owner", name: "মালিক" },
        mockPrisma,
      ),
    ).rejects.toThrow("ইতিমধ্যে পরিশোধ");

    // 4) Cancel salary -> restores Cash (+9000 -> 17000) and restores advance (settledAmount -> 0)
    await cancelSalaryPayment(
      { salaryPaymentId: slip.id, reason: "হিসাবে ভুল ছিল" },
      "u-owner",
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("17000.00");
    expect(state.advances[0].settledAmount).toBe("0.00");
    expect(state.advances[0].isSettled).toBe(false);
    expect(state.salaryPayments[0].status).toBe("CANCELLED");

    const salTxn = state.transactions.find((t) => t.category === "SALARY");
    expect(salTxn?.status).toBe("CANCELLED");
  });

  it("rejects attendance for future dates and dates before join date", async () => {
    const { mockPrisma } = createEmployeePayrollMockDb({
      joinDateIso: "2026-06-01T06:00:00.000Z",
    });

    const tomorrow = new Date(dhakaNow().getTime() + 48 * 60 * 60 * 1000);
    const tomorrowYmd = formatInTimeZone(tomorrow, DHAKA_TZ, "yyyy-MM-dd");

    await expect(
      saveDailyAttendance(
        {
          date: tomorrowYmd,
          entries: [{ employeeId: "emp-1", status: "PRESENT" }],
        },
        "u-owner",
        mockPrisma,
      ),
    ).rejects.toThrow("ভবিষ্যতের তারিখের");

    await expect(
      saveDailyAttendance(
        {
          date: "2026-05-15",
          entries: [{ employeeId: "emp-1", status: "PRESENT" }],
        },
        "u-owner",
        mockPrisma,
      ),
    ).rejects.toThrow("যোগদানের তারিখ");
  });
});
