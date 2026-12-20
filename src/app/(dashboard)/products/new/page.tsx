import { Suspense } from "react";
import { ProductForm } from "@/components/forms/product-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { listBrands, listCategories, listUnits } from "@/lib/services/catalog";
import { suggestNextSku } from "@/lib/services/product";
import { getFullSettings } from "@/lib/services/setting";

async function NewProductContent() {
  await requirePageRole("OWNER", "MANAGER");
  const [suggestedSku, units, categories, brands, settings] = await Promise.all([
    suggestNextSku(),
    listUnits(),
    listCategories(),
    listBrands(),
    getFullSettings(),
  ]);

  return (
    <ProductForm
      mode="create"
      suggestedSku={suggestedSku}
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
