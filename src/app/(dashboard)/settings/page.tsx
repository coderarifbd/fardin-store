import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function SettingsContent() {
  await requirePageRole("OWNER");
  return <ComingSoonCard title="সেটিংস" subtitle="Shop Settings" />;
}

export default function SettingsPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <SettingsContent />
    </Suspense>
  );
}
