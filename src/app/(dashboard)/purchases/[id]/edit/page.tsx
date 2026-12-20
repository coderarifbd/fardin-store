import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { PurchaseForm } from "@/components/forms/purchase-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import {
  getPurchaseDetail,
  getPurchaseFormOptions,
} from "@/lib/services/purchase";

interface EditPurchasePageProps {
  params: Promise<{ id: string }>;
}

async function EditPurchaseContent({ params }: EditPurchasePageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const { id } = await params;

  const [purchase, options] = await Promise.all([
    getPurchaseDetail(id),
    getPurchaseFormOptions(),
  ]);

  if (!purchase) {
    notFound();
  }

  // Only DRAFT or POSTED (without returns) purchases can be edited
  if (purchase.status === "CANCELLED") {
    redirect(`/purchases/${purchase.id}`);
  }
  if (purchase.status === "POSTED" && !purchase.canEditPosted) {
    redirect(`/purchases/${purchase.id}`);
  }

  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  return (
    <PurchaseForm
      mode={purchase.status === "POSTED" ? "edit-posted" : "edit"}
      todayYmd={todayYmd}
      draft={purchase}
      initialSuppliers={options.suppliers}
      accounts={options.accounts}
      products={options.products}
    />
  );
}

export default function EditPurchasePage(props: EditPurchasePageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <EditPurchaseContent params={props.params} />
    </Suspense>
  );
}
