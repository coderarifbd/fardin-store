import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function ReportsContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="রিপোর্ট" subtitle="Income & Expense Reports" />;
}

export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <ReportsContent />
    </Suspense>
  );
}
