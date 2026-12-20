import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function ProductsContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="প্রোডাক্ট" subtitle="Products" />;
}

export default function ProductsPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <ProductsContent />
    </Suspense>
  );
}
