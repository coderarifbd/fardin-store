import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function PosContent() {
  await requirePageRole("OWNER", "MANAGER", "CASHIER");
  return <ComingSoonCard title="বিক্রয় POS" subtitle="Point of Sale" />;
}

export default function PosPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <PosContent />
    </Suspense>
  );
}
