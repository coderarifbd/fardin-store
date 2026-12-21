import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { PosTerminal } from "@/components/forms/pos-terminal";
import { PosPageSkeleton } from "@/components/layout/page-skeletons";
import { requirePageRole } from "@/lib/auth-helpers";
import {
  getPosOptions,
  getPosProductsByIds,
  getSaleDetail,
} from "@/lib/services/sale";
import { getShopInfo } from "@/lib/services/setting";

interface EditSalePageProps {
  params: Promise<{ id: string }>;
}

async function EditSaleContent({ params }: EditSalePageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const { id } = await params;

  const [sale, options, shop] = await Promise.all([
    getSaleDetail(id, { id: user.id, role: user.role }),
    getPosOptions(user.role),
    getShopInfo(),
  ]);

  if (sale === "FORBIDDEN") {
    redirect("/forbidden");
  }
  if (!sale) {
    notFound();
  }
  if (!sale.canEdit) {
    redirect(`/sales/${sale.id}`);
  }

  // Ensure all products referenced in the existing sale lines are loaded in initial products
  const loadedIds = new Set(options.products.map((p) => p.id));
  const missingIds = Array.from(
    new Set(
      sale.items.map((it) => it.productId).filter((pid) => !loadedIds.has(pid)),
    ),
  );
  const extraProducts =
    missingIds.length > 0
      ? await getPosProductsByIds(missingIds, user.role)
      : [];

  const mergedProducts = [...options.products, ...extraProducts];

  return (
    <PosTerminal
      userRole={user.role}
      products={mergedProducts}
      topProductIds={options.topProductIds}
      initialCustomers={options.customers}
      accounts={options.accounts}
      allowNegativeStock={options.allowNegativeStock}
      cashierMaxDiscountPct={options.cashierMaxDiscountPct}
      shop={shop}
      editSale={sale}
    />
  );
}

export default function EditSalePage(props: EditSalePageProps) {
  return (
    <Suspense fallback={<PosPageSkeleton />}>
      <EditSaleContent params={props.params} />
    </Suspense>
  );
}
