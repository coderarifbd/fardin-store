import { Suspense } from "react";
import { SettingsView } from "@/components/settings/settings-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { getFullSettings } from "@/lib/services/setting";

async function SettingsContent() {
  await requirePageRole("OWNER");
  const settings = await getFullSettings();
  return <SettingsView initial={settings} />;
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="h-28 animate-pulse rounded-xl border bg-card" />
            <div className="h-28 animate-pulse rounded-xl border bg-card" />
            <div className="h-28 animate-pulse rounded-xl border bg-card" />
            <div className="h-28 animate-pulse rounded-xl border bg-card" />
          </div>
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
