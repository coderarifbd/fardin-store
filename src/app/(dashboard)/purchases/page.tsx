import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function PurchasesContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="ক্রয়" subtitle="Purchases" />;
}

export default function PurchasesPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <PurchasesContent />
    </Suspense>
  );
}
