import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ProductForm } from "@/components/forms/product-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { listBrands, listCategories, listUnits } from "@/lib/services/catalog";
import { getProductDetail } from "@/lib/services/product";

interface EditProductPageProps {
  params: Promise<{ id: string }>;
}

async function EditProductContent({ params }: EditProductPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER");
  const { id } = await params;

  const [product, units, categories, brands] = await Promise.all([
    getProductDetail(id, user.role),
    listUnits(),
    listCategories(),
    listBrands(),
  ]);

  if (!product) {
    notFound();
  }

  return (
    <ProductForm
      mode="edit"
      product={product}
      units={units}
      categories={categories}
      brands={brands}
    />
  );
}

export default function EditProductPage(props: EditProductPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <EditProductContent params={props.params} />
    </Suspense>
  );
}
