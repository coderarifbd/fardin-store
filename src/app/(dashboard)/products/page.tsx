import { Suspense } from "react";
import { ProductsTable } from "@/components/tables/products-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { measurePageLoad } from "@/lib/perf";
import { listBrands, listCategories } from "@/lib/services/catalog";
import { listProducts, PRODUCTS_PAGE_SIZE } from "@/lib/services/product";

interface ProductsPageProps {
  searchParams: Promise<{
    q?: string;
    category?: string;
    brand?: string;
    status?: string;
    lowStock?: string;
    page?: string;
  }>;
}

async function ProductsContent({ searchParams }: ProductsPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const sp = await searchParams;

  const search = sp.q ?? "";
  const categoryId = sp.category ?? "";
  const brandId = sp.brand ?? "";
  const status =
    sp.status === "active" || sp.status === "inactive" ? sp.status : "all";
  const lowStock = sp.lowStock === "1";
  const page = Math.max(1, Number(sp.page) || 1);

  const [result, categories, brands] = await measurePageLoad("/products", () =>
    Promise.all([
      listProducts(
        {
          search,
          categoryId: categoryId || undefined,
          brandId: brandId || undefined,
          status,
          lowStock,
          page,
          pageSize: PRODUCTS_PAGE_SIZE,
        },
        user.role,
      ),
      listCategories(),
      listBrands(),
    ]),
  );

  return (
    <ProductsTable
      items={result.items}
      total={result.total}
      page={result.page}
      totalPages={result.totalPages}
      canManage={user.role === "OWNER" || user.role === "MANAGER"}
      isOwner={user.role === "OWNER"}
      categories={categories}
      brands={brands}
      initialFilters={{
        search,
        categoryId,
        brandId,
        status,
        lowStock,
      }}
    />
  );
}

export default function ProductsPage(props: ProductsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ProductsContent searchParams={props.searchParams} />
    </Suspense>
  );
}
