import { Suspense } from "react";
import { BulkImportView } from "@/components/settings/bulk-import-view";
import { requirePageRole } from "@/lib/auth-helpers";

export const maxDuration = 60;

async function ImportContent() {
  await requirePageRole("OWNER");
  return <BulkImportView />;
}

export default function BulkImportPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-64 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ImportContent />
    </Suspense>
  );
}
