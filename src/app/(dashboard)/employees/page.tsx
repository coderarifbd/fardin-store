import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function EmployeesContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="কর্মচারী" subtitle="Employees" />;
}

export default function EmployeesPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <EmployeesContent />
    </Suspense>
  );
}
