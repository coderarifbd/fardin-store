import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { ExpensesView } from "@/components/expenses/expenses-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { dayRange, DHAKA_TZ, dhakaNow, monthRange } from "@/lib/dates";
import { measurePageLoad } from "@/lib/perf";
import {
  currentDhakaYearMonth,
  getPendingRecurringExpenses,
  isCategoryAllowedForCashier,
  listExpenses,
} from "@/lib/services/expenses";

interface ExpensesPageProps {
  searchParams: Promise<{
    from?: string;
    to?: string;
    category?: string;
    account?: string;
    q?: string;
    page?: string;
  }>;
}

function resolveRange(fromParam?: string, toParam?: string) {
  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const now = dhakaNow();
  const year = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const month = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const def = monthRange(year, month);

  const from =
    fromParam && ymdRegex.test(fromParam)
      ? fromParam
      : formatInTimeZone(def.start, DHAKA_TZ, "yyyy-MM-dd");
  const to =
    toParam && ymdRegex.test(toParam)
      ? toParam
      : formatInTimeZone(def.end, DHAKA_TZ, "yyyy-MM-dd");

  return {
    from,
    to,
    range: {
      start: dayRange(from).start,
      end: dayRange(to).end,
    },
  };
}

async function ExpensesContent({ searchParams }: ExpensesPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const sp = await searchParams;

  const { from, to, range } = resolveRange(sp.from, sp.to);
  const categoryId = sp.category?.trim() ?? "";
  const accountId = sp.account?.trim() ?? "";
  const search = sp.q?.trim() ?? "";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);
  const currentMonth = currentDhakaYearMonth();

  const isCashier = user.role === "CASHIER";
  const canManage = !isCashier;

  const [listResult, pendingRecurring, allCategories, accounts] =
    await measurePageLoad("/expenses", () =>
      Promise.all([
        listExpenses(
          {
            range,
            categoryId: categoryId || undefined,
            accountId: accountId || undefined,
            search: search || undefined,
            page,
          },
          { id: user.id, role: user.role },
        ),
        canManage
          ? getPendingRecurringExpenses(currentMonth)
          : Promise.resolve([]),
        db.expenseCategory.findMany({
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        }),
        canManage
          ? db.account.findMany({
              select: { id: true, name: true },
              orderBy: { name: "asc" },
            })
          : Promise.resolve([]),
      ]),
    );

  const categories = isCashier
    ? allCategories.filter((c) => isCategoryAllowedForCashier(c.name))
    : allCategories;

  return (
    <ExpensesView
      items={listResult.items}
      totalCount={listResult.totalCount}
      page={listResult.page}
      totalPages={listResult.totalPages}
      rangeTotal={listResult.rangeTotal}
      todayTotal={listResult.todayTotal}
      monthTotal={listResult.monthTotal}
      categoryBreakdown={listResult.categoryBreakdown}
      pendingRecurring={pendingRecurring}
      currentMonth={currentMonth}
      categories={categories}
      accounts={accounts}
      isOwner={user.role === "OWNER"}
      canManage={canManage}
      initialFilters={{ from, to, categoryId, accountId, search }}
    />
  );
}

export default function ExpensesPage(props: ExpensesPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ExpensesContent searchParams={props.searchParams} />
    </Suspense>
  );
}
