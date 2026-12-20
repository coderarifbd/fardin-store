import { Suspense } from "react";
import { CategoriesTable } from "@/components/tables/categories-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listCategories } from "@/lib/services/catalog";

async function CategoriesContent() {
  await requirePageRole("OWNER", "MANAGER");
  const categories = await listCategories();
  return <CategoriesTable categories={categories} />;
}

export default function ProductCategoriesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <CategoriesContent />
    </Suspense>
  );
}
