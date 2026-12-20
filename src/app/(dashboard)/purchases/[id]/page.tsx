import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PurchaseView } from "@/components/print/purchase-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { getPurchaseDetail } from "@/lib/services/purchase";
import { getShopInfo } from "@/lib/services/setting";

interface PurchaseDetailPageProps {
  params: Promise<{ id: string }>;
}

async function PurchaseDetailContent({ params }: PurchaseDetailPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const { id } = await params;

  const [purchase, shop] = await Promise.all([
    getPurchaseDetail(id),
    getShopInfo(),
  ]);

  if (!purchase) {
    notFound();
  }

  return <PurchaseView purchase={purchase} shop={shop} />;
}

export default function PurchaseDetailPage(props: PurchaseDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <PurchaseDetailContent params={props.params} />
    </Suspense>
  );
}
