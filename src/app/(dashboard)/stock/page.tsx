import { Suspense } from "react";
import { StockTable } from "@/components/tables/stock-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { measurePageLoad } from "@/lib/perf";
import { listStock } from "@/lib/services/stock";

interface StockPageProps {
  searchParams: Promise<{
    q?: string;
    category?: string;
    low?: string;
    zero?: string;
    page?: string;
  }>;
}

async function StockContent({ searchParams }: StockPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const sp = await searchParams;

  const search = sp.q?.trim() ?? "";
  const categoryId = sp.category?.trim() ?? "";
  const lowStock = sp.low === "1";
  const zeroStock = sp.zero === "1";
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const [result, categories] = await measurePageLoad("/stock", () =>
    Promise.all([
      listStock(
        {
          search,
          categoryId: categoryId || undefined,
          lowStock,
          zeroStock,
          page,
        },
        user.role,
      ),
      db.category.findMany({
        select: { id: true, name: true },
        orderBy: { name: "asc" },
      }),
    ]),
  );

  return (
    <StockTable
      items={result.items}
      totalCount={result.totalCount}
      page={result.page}
      totalPages={result.totalPages}
      totalStockValue={result.totalStockValue}
      canSeeCost={user.role !== "CASHIER"}
      canAdjust={user.role === "OWNER" || user.role === "MANAGER"}
      isOwner={user.role === "OWNER"}
      categories={categories}
      initialFilters={{ search, categoryId, lowStock, zeroStock }}
    />
  );
}

export default function StockPage(props: StockPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <StockContent searchParams={props.searchParams} />
    </Suspense>
  );
}
