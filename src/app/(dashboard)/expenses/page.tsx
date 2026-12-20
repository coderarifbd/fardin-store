import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function ExpensesContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="খরচ" subtitle="Operating Expenses" />;
}

export default function ExpensesPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <ExpensesContent />
    </Suspense>
  );
}
