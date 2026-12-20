import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function StockContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="স্টক" subtitle="Inventory & Stock" />;
}

export default function StockPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <StockContent />
    </Suspense>
  );
}
