import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function CustomersContent() {
  await requirePageRole("OWNER", "MANAGER", "CASHIER");
  return <ComingSoonCard title="কাস্টমার" subtitle="Customers" />;
}

export default function CustomersPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <CustomersContent />
    </Suspense>
  );
}
