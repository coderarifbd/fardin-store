import { Suspense } from "react";
import { UnitsTable } from "@/components/tables/units-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listUnits } from "@/lib/services/catalog";

async function UnitsContent() {
  const user = await requirePageRole("OWNER", "MANAGER");
  const units = await listUnits();
  return <UnitsTable units={units} canEdit={user.role === "OWNER"} />;
}

export default function SettingsUnitsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <UnitsContent />
    </Suspense>
  );
}
