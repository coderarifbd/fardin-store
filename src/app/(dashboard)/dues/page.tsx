import { Suspense } from "react";
import { DuesView } from "@/components/accounts/dues-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { measurePageLoad } from "@/lib/perf";
import { getDuesOverview } from "@/lib/services/payments";

async function DuesContent() {
  await requirePageRole("OWNER", "MANAGER");
  const data = await measurePageLoad("/dues", () => getDuesOverview());
  return <DuesView data={data} />;
}

export default function DuesPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <DuesContent />
    </Suspense>
  );
}
