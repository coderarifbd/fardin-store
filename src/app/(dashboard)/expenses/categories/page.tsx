import { Suspense } from "react";
import { ExpenseCategoriesView } from "@/components/expenses/expense-categories-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { listExpenseCategories } from "@/lib/services/expenses";

async function ExpenseCategoriesContent() {
  await requirePageRole("OWNER", "MANAGER");
  const categories = await listExpenseCategories();
  return <ExpenseCategoriesView categories={categories} />;
}

export default function ExpenseCategoriesPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ExpenseCategoriesContent />
    </Suspense>
  );
}
