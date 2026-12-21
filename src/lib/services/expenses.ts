import Decimal from "decimal.js";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import type {
  AccountType,
  DocStatus,
  Prisma,
  Role,
} from "@/generated/prisma/client";
import { db } from "@/lib/db";
import {
  dayRange,
  DHAKA_TZ,
  dhakaNow,
  monthRange,
  type DateRange,
} from "@/lib/dates";
import { add, round2, sub } from "@/lib/money";
import { digitVariants, tokenizeQuery } from "@/lib/search-utils";
import { TRANSFER_FEE_CATEGORY_NAME } from "@/lib/services/accounts";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  CancelExpenseInput,
  CreateExpenseInput,
  ExpenseCategoryInput,
  RecurringExpenseInput,
  UpdateExpenseCategoryInput,
  UpdateExpenseInput,
} from "@/lib/validations/expense";

export const EXPENSES_PAGE_SIZE = 25;
export const DEFAULT_CASHIER_EXPENSE_LIMIT = "500.00";

const CASHIER_ALLOWED_CATEGORY_KEYWORDS = ["নাস্তা", "পরিবহন"];

export function isCategoryAllowedForCashier(categoryName: string): boolean {
  const normalized = categoryName.trim();
  return CASHIER_ALLOWED_CATEGORY_KEYWORDS.some((kw) =>
    normalized.includes(kw),
  );
}

function parseDhakaDateYmd(ymd: string): Date {
  return fromZonedTime(`${ymd}T12:00:00.000`, DHAKA_TZ);
}

export function isSameDhakaDay(date: Date, now: Date = dhakaNow()): boolean {
  const today = dayRange(now);
  const t = date.getTime();
  return t >= today.start.getTime() && t <= today.end.getTime();
}

export function currentDhakaYearMonth(now: Date = dhakaNow()): string {
  return formatInTimeZone(now, DHAKA_TZ, "yyyy-MM");
}

// ---------------------------------------------------------------------------
// Expense CRUD (Create / Same-Day Edit / Cancel)
// ---------------------------------------------------------------------------

export interface CreateExpenseResult {
  id: string;
  accountBalanceAfter: string;
  wentNegative: boolean;
}

export async function createExpense(
  input: CreateExpenseInput,
  actor: { id: string; role: Role },
  prismaClient: typeof db = db,
): Promise<CreateExpenseResult> {
  const amount = round2(input.amount);
  if (amount.lte(0)) {
    throw new Error("খরচের পরিমাণ শূন্যের বেশি হতে হবে");
  }

  const expDate = parseDhakaDateYmd(input.date);

  return prismaClient.$transaction(async (tx) => {
    const [category, account, setting] = await Promise.all([
      tx.expenseCategory.findUnique({
        where: { id: input.categoryId },
        select: { id: true, name: true, isActive: true },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: {
          id: true,
          name: true,
          type: true,
          balance: true,
          isActive: true,
        },
      }),
      tx.setting.findFirst({
        select: { cashierExpenseLimit: true },
      }),
    ]);

    if (!category || !category.isActive) {
      throw new Error("নির্বাচিত খরচের খাত পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!account || !account.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    if (actor.role === "CASHIER") {
      if (account.type !== "CASH") {
        throw new Error(
          "ক্যাশিয়ার শুধুমাত্র ক্যাশ অ্যাকাউন্ট থেকে খরচ এন্ট্রি করতে পারবেন",
        );
      }
      if (!isCategoryAllowedForCashier(category.name)) {
        throw new Error(
          "ক্যাশিয়ার শুধুমাত্র দৈনন্দিন ছোট খরচ (নাস্তা ও পরিবহন) এন্ট্রি করতে পারবেন",
        );
      }
      const limit = round2(
        setting?.cashierExpenseLimit ?? DEFAULT_CASHIER_EXPENSE_LIMIT,
      );
      if (amount.gt(limit)) {
        throw new Error(
          `ক্যাশিয়ার সর্বোচ্চ ৳${limit.toFixed(2)} পর্যন্ত খরচ এন্ট্রি করতে পারবেন`,
        );
      }
    }

    // If linked to a recurring expense, prevent duplicate posting for the same month
    const recurringExpenseId = input.recurringExpenseId?.trim() || null;
    const recurringMonth = recurringExpenseId
      ? input.recurringMonth?.trim() ||
        formatInTimeZone(expDate, DHAKA_TZ, "yyyy-MM")
      : null;

    if (recurringExpenseId && recurringMonth) {
      const alreadyPaid = await tx.expense.findFirst({
        where: {
          recurringExpenseId,
          recurringMonth,
          status: "POSTED",
        },
        select: { id: true },
      });
      if (alreadyPaid) {
        throw new Error("এই মাসের নিয়মিত খরচটি ইতিমধ্যে পরিশোধ করা হয়েছে");
      }
    }

    const noteText = input.note?.trim() || null;

    const expense = await tx.expense.create({
      data: {
        categoryId: category.id,
        accountId: account.id,
        date: expDate,
        amount: amount.toFixed(2),
        status: "POSTED",
        recurringExpenseId,
        recurringMonth,
        note: noteText,
        createdById: actor.id,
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
        date: expDate,
        direction: "OUT",
        amount: amount.toFixed(2),
        category: "EXPENSE",
        status: "POSTED",
        refType: "EXPENSE",
        refId: expense.id,
        note: noteText ? `${category.name} — ${noteText}` : category.name,
        createdById: actor.id,
      },
    });

    await writeAuditLog(tx, {
      userId: actor.id,
      action: "EXPENSE_CREATE",
      entity: "Expense",
      entityId: expense.id,
      after: {
        categoryId: category.id,
        categoryName: category.name,
        accountId: account.id,
        amount: amount.toFixed(2),
        recurringExpenseId,
        recurringMonth,
        note: noteText,
      },
    });

    return {
      id: expense.id,
      accountBalanceAfter: nextBalance.toFixed(2),
      wentNegative: nextBalance.lt(0),
    };
  });
}

export async function updateSameDayExpense(
  input: UpdateExpenseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ accountBalanceAfter: string; wentNegative: boolean }> {
  const newAmount = round2(input.amount);
  if (newAmount.lte(0)) {
    throw new Error("খরচের পরিমাণ শূন্যের বেশি হতে হবে");
  }

  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: input.id },
      select: {
        id: true,
        categoryId: true,
        accountId: true,
        date: true,
        amount: true,
        status: true,
        note: true,
      },
    });

    if (!existing) {
      throw new Error("খরচ পাওয়া যায়নি");
    }
    if (existing.status !== "POSTED") {
      throw new Error("শুধুমাত্র সক্রিয় (পোস্টেড) খরচ সম্পাদনা করা যাবে");
    }
    if (!isSameDhakaDay(existing.date)) {
      throw new Error(
        "শুধুমাত্র আজকের খরচ সম্পাদনা করা যাবে। পুরাতন খরচ বাতিল করুন।",
      );
    }

    const [category, newAccount] = await Promise.all([
      tx.expenseCategory.findUnique({
        where: { id: input.categoryId },
        select: { id: true, name: true, isActive: true },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, name: true, balance: true, isActive: true },
      }),
    ]);

    if (!category || !category.isActive) {
      throw new Error("নির্বাচিত খরচের খাত পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!newAccount || !newAccount.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const oldAmount = round2(existing.amount);
    let nextNewAccountBalance: Decimal;

    if (existing.accountId === newAccount.id) {
      // Restore old, deduct new
      nextNewAccountBalance = round2(
        sub(add(newAccount.balance, oldAmount), newAmount),
      );
      await tx.account.update({
        where: { id: newAccount.id },
        data: { balance: nextNewAccountBalance.toFixed(2) },
      });
    } else {
      const oldAccount = await tx.account.findUnique({
        where: { id: existing.accountId },
        select: { id: true, balance: true },
      });
      if (oldAccount) {
        const restoredOld = round2(add(oldAccount.balance, oldAmount));
        await tx.account.update({
          where: { id: oldAccount.id },
          data: { balance: restoredOld.toFixed(2) },
        });
      }
      nextNewAccountBalance = round2(sub(newAccount.balance, newAmount));
      await tx.account.update({
        where: { id: newAccount.id },
        data: { balance: nextNewAccountBalance.toFixed(2) },
      });
    }

    const noteText = input.note?.trim() || null;

    await tx.expense.update({
      where: { id: existing.id },
      data: {
        categoryId: category.id,
        accountId: newAccount.id,
        amount: newAmount.toFixed(2),
        note: noteText,
      },
    });

    await tx.transaction.updateMany({
      where: {
        refType: "EXPENSE",
        refId: existing.id,
        status: "POSTED",
      },
      data: {
        accountId: newAccount.id,
        amount: newAmount.toFixed(2),
        note: noteText ? `${category.name} — ${noteText}` : category.name,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EXPENSE_UPDATE",
      entity: "Expense",
      entityId: existing.id,
      before: {
        categoryId: existing.categoryId,
        accountId: existing.accountId,
        amount: oldAmount.toFixed(2),
        note: existing.note,
      },
      after: {
        categoryId: category.id,
        accountId: newAccount.id,
        amount: newAmount.toFixed(2),
        note: noteText,
      },
    });

    return {
      accountBalanceAfter: nextNewAccountBalance.toFixed(2),
      wentNegative: nextNewAccountBalance.lt(0),
    };
  });
}

export async function cancelExpense(
  input: CancelExpenseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const reason = input.reason.trim();
  if (!reason) {
    throw new Error("বাতিলের কারণ লিখুন");
  }

  const now = dhakaNow();

  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: input.id },
      include: {
        account: { select: { id: true, balance: true } },
      },
    });

    if (!existing) {
      throw new Error("খরচ পাওয়া যায়নি");
    }
    if (existing.status === "CANCELLED") {
      throw new Error("এই খরচটি ইতিমধ্যে বাতিল করা হয়েছে");
    }

    const amount = round2(existing.amount);

    await tx.expense.update({
      where: { id: existing.id },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: reason,
        note: existing.note
          ? `${existing.note} [বাতিল: ${reason}]`
          : `[বাতিল: ${reason}]`,
      },
    });

    await tx.transaction.updateMany({
      where: {
        refType: "EXPENSE",
        refId: existing.id,
        status: "POSTED",
      },
      data: {
        status: "CANCELLED",
        cancelledAt: now,
        cancelReason: reason,
      },
    });

    const restoredBalance = round2(add(existing.account.balance, amount));
    await tx.account.update({
      where: { id: existing.accountId },
      data: { balance: restoredBalance.toFixed(2) },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EXPENSE_CANCEL",
      entity: "Expense",
      entityId: existing.id,
      before: { status: existing.status, amount: amount.toFixed(2) },
      after: { status: "CANCELLED", reason },
    });
  });
}

// ---------------------------------------------------------------------------
// Expense Categories (/expenses/categories)
// ---------------------------------------------------------------------------

export interface ExpenseCategoryListItem {
  id: string;
  name: string;
  isActive: boolean;
  usageCount: number;
}

export async function listExpenseCategories(): Promise<
  ExpenseCategoryListItem[]
> {
  // Ensure "ব্যাংক/বিকাশ চার্জ" always exists alongside seeded categories
  const feeCat = await db.expenseCategory.findUnique({
    where: { name: TRANSFER_FEE_CATEGORY_NAME },
    select: { id: true },
  });
  if (!feeCat) {
    await db.expenseCategory.create({
      data: { name: TRANSFER_FEE_CATEGORY_NAME, isActive: true },
    });
  }

  const rows = await db.expenseCategory.findMany({
    include: {
      _count: {
        select: { expenses: true, recurringExpenses: true },
      },
    },
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    isActive: r.isActive,
    usageCount: r._count.expenses + r._count.recurringExpenses,
  }));
}

export async function createExpenseCategory(
  input: ExpenseCategoryInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string }> {
  const name = input.name.trim();
  return prismaClient.$transaction(async (tx) => {
    const dup = await tx.expenseCategory.findFirst({
      where: { name: { equals: name, mode: "insensitive" } },
      select: { id: true },
    });
    if (dup) {
      throw new Error("এই নামে একটি খরচের খাত ইতিমধ্যে রয়েছে");
    }

    const created = await tx.expenseCategory.create({
      data: { name, isActive: true },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EXPENSE_CATEGORY_CREATE",
      entity: "ExpenseCategory",
      entityId: created.id,
      after: { name },
    });

    return { id: created.id };
  });
}

export async function updateExpenseCategory(
  input: UpdateExpenseCategoryInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const name = input.name.trim();
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.expenseCategory.findUnique({
      where: { id: input.id },
    });
    if (!existing) {
      throw new Error("খরচের খাত পাওয়া যায়নি");
    }

    const dup = await tx.expenseCategory.findFirst({
      where: {
        id: { not: input.id },
        name: { equals: name, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (dup) {
      throw new Error("এই নামে আরেকটি খরচের খাত ইতিমধ্যে রয়েছে");
    }

    await tx.expenseCategory.update({
      where: { id: input.id },
      data: { name },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EXPENSE_CATEGORY_UPDATE",
      entity: "ExpenseCategory",
      entityId: input.id,
      before: { name: existing.name },
      after: { name },
    });
  });
}

export async function toggleExpenseCategoryActive(
  id: string,
  isActive: boolean,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.expenseCategory.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("খরচের খাত পাওয়া যায়নি");
    }

    await tx.expenseCategory.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive
        ? "EXPENSE_CATEGORY_ACTIVATE"
        : "EXPENSE_CATEGORY_DEACTIVATE",
      entity: "ExpenseCategory",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

export async function deleteExpenseCategory(
  id: string,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.expenseCategory.findUnique({
      where: { id },
      include: {
        _count: { select: { expenses: true, recurringExpenses: true } },
      },
    });
    if (!existing) {
      throw new Error("খরচের খাত পাওয়া যায়নি");
    }
    if (existing._count.expenses + existing._count.recurringExpenses > 0) {
      throw new Error(
        "এই খাতটি ইতিমধ্যে ব্যবহৃত হয়েছে, তাই মুছে ফেলা যাবে না। প্রয়োজনে নিষ্ক্রিয় করুন।",
      );
    }

    await tx.expenseCategory.delete({ where: { id } });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "EXPENSE_CATEGORY_DELETE",
      entity: "ExpenseCategory",
      entityId: id,
      before: { name: existing.name },
    });
  });
}

// ---------------------------------------------------------------------------
// Recurring Monthly Expenses (/expenses/recurring, OWNER only)
// ---------------------------------------------------------------------------

export interface RecurringExpenseItem {
  id: string;
  name: string;
  categoryId: string;
  categoryName: string;
  accountId: string;
  accountName: string;
  amount: string;
  dayOfMonth: number;
  isActive: boolean;
  note: string | null;
}

export async function listRecurringExpenses(): Promise<RecurringExpenseItem[]> {
  const rows = await db.recurringExpense.findMany({
    include: {
      category: { select: { name: true } },
      account: { select: { name: true } },
    },
    orderBy: [{ isActive: "desc" }, { dayOfMonth: "asc" }, { name: "asc" }],
  });

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    categoryId: r.categoryId,
    categoryName: r.category.name,
    accountId: r.accountId,
    accountName: r.account.name,
    amount: round2(r.amount).toFixed(2),
    dayOfMonth: r.dayOfMonth,
    isActive: r.isActive,
    note: r.note,
  }));
}

export async function createRecurringExpense(
  input: RecurringExpenseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<{ id: string }> {
  const amount = round2(input.amount);
  return prismaClient.$transaction(async (tx) => {
    const [cat, acc] = await Promise.all([
      tx.expenseCategory.findUnique({
        where: { id: input.categoryId },
        select: { id: true, isActive: true },
      }),
      tx.account.findUnique({
        where: { id: input.accountId },
        select: { id: true, isActive: true },
      }),
    ]);

    if (!cat || !cat.isActive) {
      throw new Error("নির্বাচিত খাত পাওয়া যায়নি বা নিষ্ক্রিয়");
    }
    if (!acc || !acc.isActive) {
      throw new Error("নির্বাচিত অ্যাকাউন্ট পাওয়া যায়নি বা নিষ্ক্রিয়");
    }

    const created = await tx.recurringExpense.create({
      data: {
        name: input.name.trim(),
        categoryId: cat.id,
        accountId: acc.id,
        amount: amount.toFixed(2),
        dayOfMonth: input.dayOfMonth,
        note: input.note?.trim() || null,
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "RECURRING_EXPENSE_CREATE",
      entity: "RecurringExpense",
      entityId: created.id,
      after: {
        name: created.name,
        categoryId: cat.id,
        accountId: acc.id,
        amount: amount.toFixed(2),
        dayOfMonth: input.dayOfMonth,
      },
    });

    return { id: created.id };
  });
}

export async function updateRecurringExpense(
  id: string,
  input: RecurringExpenseInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  const amount = round2(input.amount);
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.recurringExpense.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("নিয়মিত খরচ পাওয়া যায়নি");
    }

    await tx.recurringExpense.update({
      where: { id },
      data: {
        name: input.name.trim(),
        categoryId: input.categoryId,
        accountId: input.accountId,
        amount: amount.toFixed(2),
        dayOfMonth: input.dayOfMonth,
        note: input.note?.trim() || null,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "RECURRING_EXPENSE_UPDATE",
      entity: "RecurringExpense",
      entityId: id,
      before: { name: existing.name, amount: existing.amount.toFixed(2) },
      after: { name: input.name.trim(), amount: amount.toFixed(2) },
    });
  });
}

export async function toggleRecurringExpenseActive(
  id: string,
  isActive: boolean,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<void> {
  await prismaClient.$transaction(async (tx) => {
    const existing = await tx.recurringExpense.findUnique({ where: { id } });
    if (!existing) {
      throw new Error("নিয়মিত খরচ পাওয়া যায়নি");
    }
    await tx.recurringExpense.update({ where: { id }, data: { isActive } });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive
        ? "RECURRING_EXPENSE_ACTIVATE"
        : "RECURRING_EXPENSE_DEACTIVATE",
      entity: "RecurringExpense",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

export async function getPendingRecurringExpenses(
  yearMonth: string = currentDhakaYearMonth(),
  prismaClient: typeof db = db,
): Promise<RecurringExpenseItem[]> {
  const [activeRecurring, paidThisMonth] = await Promise.all([
    prismaClient.recurringExpense.findMany({
      where: { isActive: true },
      include: {
        category: { select: { name: true } },
        account: { select: { name: true } },
      },
      orderBy: [{ dayOfMonth: "asc" }, { name: "asc" }],
    }),
    prismaClient.expense.findMany({
      where: {
        recurringMonth: yearMonth,
        recurringExpenseId: { not: null },
        status: "POSTED",
      },
      select: { recurringExpenseId: true },
    }),
  ]);

  const paidIds = new Set(
    paidThisMonth.map((e) => e.recurringExpenseId).filter(Boolean),
  );

  return activeRecurring
    .filter((r) => !paidIds.has(r.id))
    .map((r) => ({
      id: r.id,
      name: r.name,
      categoryId: r.categoryId,
      categoryName: r.category.name,
      accountId: r.accountId,
      accountName: r.account.name,
      amount: round2(r.amount).toFixed(2),
      dayOfMonth: r.dayOfMonth,
      isActive: r.isActive,
      note: r.note,
    }));
}

// ---------------------------------------------------------------------------
// List Expenses & Form Context
// ---------------------------------------------------------------------------

export interface ExpenseListItem {
  id: string;
  date: string;
  dateYmd: string;
  categoryId: string;
  categoryName: string;
  accountId: string;
  accountName: string;
  amount: string;
  note: string | null;
  status: DocStatus;
  createdByName: string;
  canEdit: boolean;
  canCancel: boolean;
}

export interface CategoryBreakdownItem {
  categoryId: string;
  categoryName: string;
  total: string;
}

export interface ListExpensesResult {
  items: ExpenseListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  rangeTotal: string;
  todayTotal: string;
  monthTotal: string;
  categoryBreakdown: CategoryBreakdownItem[];
}

export async function listExpenses(
  params: {
    range: DateRange;
    categoryId?: string;
    accountId?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  },
  actor: { id: string; role: Role },
): Promise<ListExpensesResult> {
  const pageSize = params.pageSize ?? EXPENSES_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);
  const isCashier = actor.role === "CASHIER";
  const now = dhakaNow();
  const today = dayRange(now);
  const curYear = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const curMonth = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const thisMonth = monthRange(curYear, curMonth);

  const scopeFilter: Prisma.ExpenseWhereInput = isCashier
    ? { createdById: actor.id }
    : {};

  const andConditions: Prisma.ExpenseWhereInput[] = [
    scopeFilter,
    { date: { gte: params.range.start, lte: params.range.end } },
  ];

  if (params.categoryId) {
    andConditions.push({ categoryId: params.categoryId });
  }
  if (params.accountId && !isCashier) {
    andConditions.push({ accountId: params.accountId });
  }
  const search = params.search?.trim();
  if (search) {
    const tokens = tokenizeQuery(search);
    for (const tok of tokens) {
      const variants = digitVariants(tok);
      andConditions.push({
        OR: variants.flatMap((v) => [
          { note: { contains: v, mode: "insensitive" } },
          { category: { name: { contains: v, mode: "insensitive" } } },
        ]),
      });
    }
  }

  const where: Prisma.ExpenseWhereInput = { AND: andConditions };
  const postedRangeWhere: Prisma.ExpenseWhereInput = {
    AND: [...andConditions, { status: "POSTED" }],
  };

  const [
    totalCount,
    rows,
    rangeSumAgg,
    todaySumAgg,
    monthSumAgg,
    breakdownGroups,
    categories,
  ] = await Promise.all([
    db.expense.count({ where }),
    db.expense.findMany({
      where,
      select: {
        id: true,
        date: true,
        categoryId: true,
        accountId: true,
        amount: true,
        note: true,
        status: true,
        category: { select: { name: true } },
        account: { select: { name: true } },
        createdBy: { select: { name: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.expense.aggregate({
      where: postedRangeWhere,
      _sum: { amount: true },
    }),
    db.expense.aggregate({
      where: {
        ...scopeFilter,
        status: "POSTED",
        date: { gte: today.start, lte: today.end },
      },
      _sum: { amount: true },
    }),
    db.expense.aggregate({
      where: {
        ...scopeFilter,
        status: "POSTED",
        date: { gte: thisMonth.start, lte: thisMonth.end },
      },
      _sum: { amount: true },
    }),
    db.expense.groupBy({
      by: ["categoryId"],
      where: postedRangeWhere,
      _sum: { amount: true },
    }),
    db.expenseCategory.findMany({ select: { id: true, name: true } }),
  ]);

  const catNameMap = new Map(categories.map((c) => [c.id, c.name]));
  const categoryBreakdown: CategoryBreakdownItem[] = breakdownGroups
    .map((g) => ({
      categoryId: g.categoryId,
      categoryName: catNameMap.get(g.categoryId) ?? "অন্যান্য",
      total: round2(g._sum.amount ?? 0).toFixed(2),
    }))
    .sort((a, b) => Number(b.total) - Number(a.total));

  const isManagerPlus = !isCashier;

  return {
    items: rows.map((e) => {
      const sameDay = isSameDhakaDay(e.date, now);
      return {
        id: e.id,
        date: e.date.toISOString(),
        dateYmd: formatInTimeZone(e.date, DHAKA_TZ, "yyyy-MM-dd"),
        categoryId: e.categoryId,
        categoryName: e.category.name,
        accountId: e.accountId,
        accountName: e.account.name,
        amount: round2(e.amount).toFixed(2),
        note: e.note,
        status: e.status,
        createdByName: e.createdBy.name,
        canEdit: isManagerPlus && e.status === "POSTED" && sameDay,
        canCancel: isManagerPlus && e.status === "POSTED",
      };
    }),
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
    rangeTotal: round2(rangeSumAgg._sum.amount ?? 0).toFixed(2),
    todayTotal: round2(todaySumAgg._sum.amount ?? 0).toFixed(2),
    monthTotal: round2(monthSumAgg._sum.amount ?? 0).toFixed(2),
    categoryBreakdown,
  };
}

export interface ExpenseFormContextData {
  todayYmd: string;
  currentMonth: string;
  isCashier: boolean;
  cashierLimit: string;
  categories: Array<{ id: string; name: string }>;
  accounts: Array<{
    id: string;
    name: string;
    type: AccountType;
    balance: string | null;
  }>;
}

export async function getExpenseFormContext(
  actorRole: Role,
): Promise<ExpenseFormContextData> {
  const isCashier = actorRole === "CASHIER";
  const now = dhakaNow();

  const [allCategories, accounts, setting] = await Promise.all([
    db.expenseCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.account.findMany({
      where: isCashier
        ? { isActive: true, type: "CASH" }
        : { isActive: true },
      select: { id: true, name: true, type: true, balance: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
    db.setting.findFirst({ select: { cashierExpenseLimit: true } }),
  ]);

  const categories = isCashier
    ? allCategories.filter((c) => isCategoryAllowedForCashier(c.name))
    : allCategories;

  return {
    todayYmd: formatInTimeZone(now, DHAKA_TZ, "yyyy-MM-dd"),
    currentMonth: formatInTimeZone(now, DHAKA_TZ, "yyyy-MM"),
    isCashier,
    cashierLimit: round2(
      setting?.cashierExpenseLimit ?? DEFAULT_CASHIER_EXPENSE_LIMIT,
    ).toFixed(2),
    categories,
    accounts: accounts.map((a) => ({
      id: a.id,
      name: a.name,
      type: a.type,
      balance: isCashier ? null : round2(a.balance).toFixed(2),
    })),
  };
}
