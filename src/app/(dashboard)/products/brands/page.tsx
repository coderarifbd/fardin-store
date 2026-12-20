import { Suspense } from "react";
import { BrandsTable } from "@/components/tables/brands-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listBrands } from "@/lib/services/catalog";

async function BrandsContent() {
  await requirePageRole("OWNER", "MANAGER");
  const brands = await listBrands();
  return <BrandsTable brands={brands} />;
}

export default function ProductBrandsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <BrandsContent />
    </Suspense>
  );
}
