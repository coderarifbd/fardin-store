import { Suspense } from "react";
import { RecurringExpensesView } from "@/components/expenses/recurring-expenses-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { listRecurringExpenses } from "@/lib/services/expenses";

async function RecurringExpensesContent() {
  await requirePageRole("OWNER");
  const [items, categories, accounts] = await Promise.all([
    listRecurringExpenses(),
    db.expenseCategory.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    db.account.findMany({
      where: { isActive: true },
      select: { id: true, name: true },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    }),
  ]);

  return (
    <RecurringExpensesView
      items={items}
      categories={categories}
      accounts={accounts}
    />
  );
}

export default function RecurringExpensesPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-4xl space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <RecurringExpensesContent />
    </Suspense>
  );
}
