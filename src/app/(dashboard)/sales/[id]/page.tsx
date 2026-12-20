import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { SaleDetailView } from "@/components/print/sale-detail-view";
import type { MemoPrintMode } from "@/components/print/sale-memo";
import { requirePageRole } from "@/lib/auth-helpers";
import { getSaleDetail } from "@/lib/services/sale";
import { getShopInfo } from "@/lib/services/setting";

interface SaleDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ print?: string }>;
}

async function SaleDetailContent({
  params,
  searchParams,
}: SaleDetailPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const [{ id }, sp] = await Promise.all([params, searchParams]);

  const [sale, shop] = await Promise.all([
    getSaleDetail(id, { id: user.id, role: user.role }),
    getShopInfo(),
  ]);

  if (sale === "FORBIDDEN") {
    redirect("/forbidden");
  }
  if (!sale) {
    notFound();
  }

  const initialPrint: MemoPrintMode | null =
    sp.print === "thermal" || sp.print === "a4" ? sp.print : null;

  return (
    <SaleDetailView
      sale={sale}
      shop={shop}
      canManage={user.role === "OWNER" || user.role === "MANAGER"}
      initialPrint={initialPrint}
    />
  );
}

export default function SaleDetailPage(props: SaleDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SaleDetailContent
        params={props.params}
        searchParams={props.searchParams}
      />
    </Suspense>
  );
}
