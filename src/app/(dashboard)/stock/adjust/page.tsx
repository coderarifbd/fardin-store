import { Suspense } from "react";
import { StockAdjustForm } from "@/components/forms/stock-adjust-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { getStockAdjustOptions } from "@/lib/services/stock";

interface StockAdjustPageProps {
  searchParams: Promise<{ product?: string }>;
}

async function StockAdjustContent({ searchParams }: StockAdjustPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const [products, sp] = await Promise.all([
    getStockAdjustOptions(),
    searchParams,
  ]);

  return (
    <StockAdjustForm
      products={products}
      initialProductId={sp.product?.trim() || undefined}
    />
  );
}

export default function StockAdjustPage(props: StockAdjustPageProps) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <StockAdjustContent searchParams={props.searchParams} />
    </Suspense>
  );
}
