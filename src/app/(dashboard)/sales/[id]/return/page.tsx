import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { SaleReturnForm } from "@/components/forms/sale-return-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { getSaleReturnFormData } from "@/lib/services/returns";
import { getShopInfo } from "@/lib/services/setting";

interface SaleReturnPageProps {
  params: Promise<{ id: string }>;
}

async function SaleReturnContent({ params }: SaleReturnPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const { id } = await params;

  const [data, shop] = await Promise.all([
    getSaleReturnFormData(id, { id: user.id, role: user.role }),
    getShopInfo(),
  ]);

  if (data === "FORBIDDEN") {
    redirect("/forbidden");
  }
  if (!data) {
    notFound();
  }

  return <SaleReturnForm data={data} shop={shop} />;
}

export default function SaleReturnPage(props: SaleReturnPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SaleReturnContent params={props.params} />
    </Suspense>
  );
}
