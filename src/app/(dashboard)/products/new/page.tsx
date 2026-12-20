import { Suspense } from "react";
import { connection } from "next/server";
import { ProductForm } from "@/components/forms/product-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { listBrands, listCategories, listUnits } from "@/lib/services/catalog";
import { getFullSettings } from "@/lib/services/setting";

async function NewProductContent() {
  await connection();
  await requirePageRole("OWNER", "MANAGER");
  const [units, categories, brands, settings] = await Promise.all([
    listUnits(),
    listCategories(),
    listBrands(),
    getFullSettings(),
  ]);

  return (
    <ProductForm
      key={crypto.randomUUID()}
      mode="create"
      defaultLowStock={settings.defaultLowStock}
      units={units}
      categories={categories}
      brands={brands}
    />
  );
}

export default function NewProductPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <NewProductContent />
    </Suspense>
  );
}
