import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function SalesContent() {
  await requirePageRole("OWNER", "MANAGER", "CASHIER");
  return <ComingSoonCard title="বিক্রয় তালিকা" subtitle="Sales" />;
}

export default function SalesPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <SalesContent />
    </Suspense>
  );
}
