import { Suspense } from "react";
import { PosTerminal } from "@/components/forms/pos-terminal";
import { requirePageRole } from "@/lib/auth-helpers";
import { measurePageLoad } from "@/lib/perf";
import { getPosOptions } from "@/lib/services/sale";
import { getShopInfo } from "@/lib/services/setting";

async function PosContent() {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const [options, shop] = await measurePageLoad("/pos", () =>
    Promise.all([getPosOptions(user.role), getShopInfo()]),
  );

  return (
    <PosTerminal
      userRole={user.role}
      products={options.products}
      topProductIds={options.topProductIds}
      initialCustomers={options.customers}
      accounts={options.accounts}
      allowNegativeStock={options.allowNegativeStock}
      cashierMaxDiscountPct={options.cashierMaxDiscountPct}
      shop={shop}
    />
  );
}

export default function PosPage() {
  return (
    <Suspense
      fallback={
        <div className="grid gap-4 lg:grid-cols-12">
          <div className="h-96 animate-pulse rounded-xl border bg-card lg:col-span-7" />
          <div className="h-96 animate-pulse rounded-xl border bg-card lg:col-span-5" />
        </div>
      }
    >
      <PosContent />
    </Suspense>
  );
}
