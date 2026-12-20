import { Suspense } from "react";
import { BackupView } from "@/components/settings/backup-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { getBackupDatabaseSummary } from "@/lib/services/backup";

async function BackupContent() {
  await requirePageRole("OWNER");
  const summary = await getBackupDatabaseSummary();
  return <BackupView summary={summary} />;
}

export default function BackupPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-32 animate-pulse rounded-xl border bg-card" />
          <div className="h-56 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <BackupContent />
    </Suspense>
  );
}
