import { Suspense } from "react";
import { notFound } from "next/navigation";
import { PurchaseReturnForm } from "@/components/forms/purchase-return-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { getPurchaseReturnFormData } from "@/lib/services/returns";

interface PurchaseReturnPageProps {
  params: Promise<{ id: string }>;
}

async function PurchaseReturnContent({ params }: PurchaseReturnPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const { id } = await params;

  const data = await getPurchaseReturnFormData(id);
  if (!data) {
    notFound();
  }

  return <PurchaseReturnForm data={data} />;
}

export default function PurchaseReturnPage(props: PurchaseReturnPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <PurchaseReturnContent params={props.params} />
    </Suspense>
  );
}
