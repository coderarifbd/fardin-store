import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function SuppliersContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="সাপ্লায়ার" subtitle="Suppliers" />;
}

export default function SuppliersPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <SuppliersContent />
    </Suspense>
  );
}
