import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import { formatInTimeZone } from "date-fns-tz";
import type { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import {
  cancelExpense,
  createExpense,
  createRecurringExpense,
  getPendingRecurringExpenses,
  updateSameDayExpense,
} from "@/lib/services/expenses";

function createExpensesMockDb(options?: {
  cashBalance?: string;
  bkashBalance?: string;
  cashierLimit?: string;
}) {
  const state = {
    setting: {
      cashierExpenseLimit: options?.cashierLimit ?? "500.00",
    },
    categories: new Map([
      ["cat-snack", { id: "cat-snack", name: "নাস্তা ও আপ্যায়ন", isActive: true }],
      ["cat-transport", { id: "cat-transport", name: "পরিবহন", isActive: true }],
      ["cat-rent", { id: "cat-rent", name: "দোকান ভাড়া", isActive: true }],
    ]),
    accounts: new Map([
      [
        "acc-cash",
        {
          id: "acc-cash",
          name: "ক্যাশ",
          type: "CASH" as const,
          balance: options?.cashBalance ?? "2000.00",
          isActive: true,
        },
      ],
      [
        "acc-bkash",
        {
          id: "acc-bkash",
          name: "বিকাশ",
          type: "MOBILE_BANKING" as const,
          balance: options?.bkashBalance ?? "5000.00",
          isActive: true,
        },
      ],
    ]),
    expenses: [] as Array<{
      id: string;
      categoryId: string;
      accountId: string;
      date: Date;
      amount: string;
      status: "POSTED" | "CANCELLED";
      cancelledAt?: Date | null;
      cancelReason?: string | null;
      recurringExpenseId: string | null;
      recurringMonth: string | null;
      note: string | null;
      createdById: string;
    }>,
    recurringExpenses: [] as Array<{
      id: string;
      name: string;
      categoryId: string;
      accountId: string;
      amount: string;
      dayOfMonth: number;
      isActive: boolean;
      note: string | null;
    }>,
    transactions: [] as Array<{
      id: string;
      accountId: string;
      date: Date;
      direction: "IN" | "OUT";
      amount: string;
      category: string;
      status: "POSTED" | "CANCELLED";
      cancelledAt?: Date | null;
      cancelReason?: string | null;
      refType: string | null;
      refId: string | null;
      note: string | null;
      createdById: string;
    }>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  let seq = 1;

  const mockTx = {
    setting: {
      findFirst: vi.fn().mockImplementation(async () => state.setting),
    },
    expenseCategory: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.categories.get(where.id) ?? null;
      }),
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
    expense: {
      findFirst: vi.fn().mockImplementation(async ({ where }) => {
        return (
          state.expenses.find((e) => {
            if (
              where?.recurringExpenseId &&
              e.recurringExpenseId !== where.recurringExpenseId
            ) {
              return false;
            }
            if (
              where?.recurringMonth &&
              e.recurringMonth !== where.recurringMonth
            ) {
              return false;
            }
            if (where?.status && e.status !== where.status) return false;
            return true;
          }) ?? null
        );
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        const e = state.expenses.find((x) => x.id === where.id);
        if (!e) return null;
        return {
          ...e,
          account: state.accounts.get(e.accountId),
        };
      }),
      findMany: vi.fn().mockImplementation(async ({ where }) => {
        return state.expenses.filter((e) => {
          if (where?.recurringMonth && e.recurringMonth !== where.recurringMonth) {
            return false;
          }
          if (where?.recurringExpenseId?.not === null && !e.recurringExpenseId) {
            return false;
          }
          if (where?.status && e.status !== where.status) return false;
          return true;
        });
      }),
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = {
          id: `exp-${seq++}`,
          cancelledAt: null,
          cancelReason: null,
          recurringExpenseId: null,
          recurringMonth: null,
          note: null,
          ...data,
        };
        state.expenses.push(row);
        return row;
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const e = state.expenses.find((x) => x.id === where.id);
        if (e) Object.assign(e, data);
        return e;
      }),
    },
    recurringExpense: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `rec-${seq++}`, ...data };
        state.recurringExpenses.push(row);
        return row;
      }),
      findMany: vi.fn().mockImplementation(async ({ where } = {}) => {
        return state.recurringExpenses
          .filter((r) =>
            where?.isActive !== undefined ? r.isActive === where.isActive : true,
          )
          .map((r) => ({
            ...r,
            category: state.categories.get(r.categoryId)!,
            account: state.accounts.get(r.accountId)!,
          }));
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

  const postedExpenseTotal = () =>
    state.expenses
      .filter((e) => e.status === "POSTED")
      .reduce((acc, e) => acc.plus(e.amount), new Decimal(0))
      .toFixed(2);

  return { state, mockPrisma, postedExpenseTotal };
}

describe("phase 10: operating expenses", () => {
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");
  const curMonth = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM");

  it("add ৳200 নাস্তা from Cash -> Cash -200, expense total +200; cancel restores Cash and excludes from total", async () => {
    const { state, mockPrisma, postedExpenseTotal } = createExpensesMockDb({
      cashBalance: "2000.00",
    });

    const created = await createExpense(
      {
        date: todayYmd,
        categoryId: "cat-snack",
        accountId: "acc-cash",
        amount: "200",
        note: "চা-নাস্তা",
      },
      { id: "u-owner", role: "OWNER" },
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("1800.00");
    expect(postedExpenseTotal()).toBe("200.00");
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      direction: "OUT",
      category: "EXPENSE",
      status: "POSTED",
      amount: "200.00",
      refType: "EXPENSE",
      refId: created.id,
    });

    // Cancel it -> Cash restored to 2000, not in totals, linked txn CANCELLED
    await cancelExpense(
      { id: created.id, reason: "ভুল এন্ট্রি" },
      "u-owner",
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("2000.00");
    expect(postedExpenseTotal()).toBe("0.00");
    expect(state.expenses[0].status).toBe("CANCELLED");
    expect(state.transactions[0].status).toBe("CANCELLED");
  });

  it("enforces CASHIER restrictions: over limit rejected, bKash rejected, non-daily category rejected, valid small Cash allowed", async () => {
    const { state, mockPrisma } = createExpensesMockDb({
      cashBalance: "2000.00",
      cashierLimit: "500.00",
    });

    // Over limit (600 > 500) -> rejected
    await expect(
      createExpense(
        {
          date: todayYmd,
          categoryId: "cat-snack",
          accountId: "acc-cash",
          amount: "600",
        },
        { id: "u-cashier", role: "CASHIER" },
        mockPrisma,
      ),
    ).rejects.toThrow("সর্বোচ্চ");

    // Using bKash -> rejected
    await expect(
      createExpense(
        {
          date: todayYmd,
          categoryId: "cat-snack",
          accountId: "acc-bkash",
          amount: "200",
        },
        { id: "u-cashier", role: "CASHIER" },
        mockPrisma,
      ),
    ).rejects.toThrow("শুধুমাত্র ক্যাশ");

    // Non-daily category (দোকান ভাড়া) -> rejected
    await expect(
      createExpense(
        {
          date: todayYmd,
          categoryId: "cat-rent",
          accountId: "acc-cash",
          amount: "200",
        },
        { id: "u-cashier", role: "CASHIER" },
        mockPrisma,
      ),
    ).rejects.toThrow("দৈনন্দিন ছোট খরচ");

    // Valid small daily expense (৳200 নাস্তা from Cash) -> succeeds
    await createExpense(
      {
        date: todayYmd,
        categoryId: "cat-snack",
        accountId: "acc-cash",
        amount: "200",
      },
      { id: "u-cashier", role: "CASHIER" },
      mockPrisma,
    );
    expect(state.accounts.get("acc-cash")?.balance).toBe("1800.00");
  });

  it("allows same-day edit updating account balance and linked transaction, rejects editing older expenses", async () => {
    const { state, mockPrisma } = createExpensesMockDb({
      cashBalance: "2000.00",
      bkashBalance: "5000.00",
    });

    const created = await createExpense(
      {
        date: todayYmd,
        categoryId: "cat-snack",
        accountId: "acc-cash",
        amount: "200",
      },
      { id: "u-owner", role: "OWNER" },
      mockPrisma,
    );

    // Edit same-day expense: 200 Cash -> 350 bKash
    await updateSameDayExpense(
      {
        id: created.id,
        categoryId: "cat-transport",
        accountId: "acc-bkash",
        amount: "350",
        note: "ভ্যান ভাড়া",
      },
      "u-owner",
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("2000.00");
    expect(state.accounts.get("acc-bkash")?.balance).toBe("4650.00");
    expect(state.transactions[0]).toMatchObject({
      accountId: "acc-bkash",
      amount: "350.00",
    });

    // Make expense older than today -> edit must be rejected
    state.expenses[0].date = new Date(Date.now() - 48 * 60 * 60 * 1000);
    await expect(
      updateSameDayExpense(
        {
          id: created.id,
          categoryId: "cat-transport",
          accountId: "acc-bkash",
          amount: "400",
        },
        "u-owner",
        mockPrisma,
      ),
    ).rejects.toThrow("শুধুমাত্র আজকের খরচ");
  });

  it("recurring rent shows as pending this month until paid, then disappears (and reappears if cancelled)", async () => {
    const { state, mockPrisma } = createExpensesMockDb({
      cashBalance: "20000.00",
    });

    const rec = await createRecurringExpense(
      {
        name: "দোকান ভাড়া",
        categoryId: "cat-rent",
        accountId: "acc-cash",
        amount: "15000",
        dayOfMonth: 5,
      },
      "u-owner",
      mockPrisma,
    );

    // Pending before paying
    const pendingBefore = await getPendingRecurringExpenses(
      curMonth,
      mockPrisma,
    );
    expect(pendingBefore).toHaveLength(1);
    expect(pendingBefore[0].id).toBe(rec.id);

    // Pay recurring rent for this month
    const paidExp = await createExpense(
      {
        date: todayYmd,
        categoryId: "cat-rent",
        accountId: "acc-cash",
        amount: "15000",
        note: "দোকান ভাড়া",
        recurringExpenseId: rec.id,
        recurringMonth: curMonth,
      },
      { id: "u-owner", role: "OWNER" },
      mockPrisma,
    );

    expect(state.accounts.get("acc-cash")?.balance).toBe("5000.00");

    // Disappears from pending
    const pendingAfter = await getPendingRecurringExpenses(
      curMonth,
      mockPrisma,
    );
    expect(pendingAfter).toHaveLength(0);

    // Cancelling it makes it pending again
    await cancelExpense(
      { id: paidExp.id, reason: "ভুল মাসে এন্ট্রি" },
      "u-owner",
      mockPrisma,
    );
    const pendingAfterCancel = await getPendingRecurringExpenses(
      curMonth,
      mockPrisma,
    );
    expect(pendingAfterCancel).toHaveLength(1);
  });
});
