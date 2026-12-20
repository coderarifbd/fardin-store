import { Suspense } from "react";
import { connection } from "next/server";
import { formatInTimeZone } from "date-fns-tz";
import { PurchaseForm } from "@/components/forms/purchase-form";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { measurePageLoad } from "@/lib/perf";
import { getPurchaseFormOptions } from "@/lib/services/purchase";

async function NewPurchaseContent() {
  await connection();
  await requirePageRole("OWNER", "MANAGER");
  const options = await measurePageLoad("/purchases/new", () =>
    getPurchaseFormOptions(),
  );
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  return (
    <PurchaseForm
      key={crypto.randomUUID()}
      mode="create"
      todayYmd={todayYmd}
      initialSuppliers={options.suppliers}
      accounts={options.accounts}
      products={options.products}
    />
  );
}

export default function NewPurchasePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <NewPurchaseContent />
    </Suspense>
  );
}
