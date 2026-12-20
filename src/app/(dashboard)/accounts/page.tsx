import { Suspense } from "react";
import { ComingSoonCard } from "@/components/layout/coming-soon-card";
import { requirePageRole } from "@/lib/auth-helpers";

async function AccountsContent() {
  await requirePageRole("OWNER", "MANAGER");
  return <ComingSoonCard title="অ্যাকাউন্ট" subtitle="Cash & Accounts" />;
}

export default function AccountsPage() {
  return (
    <Suspense fallback={<div className="h-32 max-w-lg animate-pulse rounded-xl border bg-card" />}>
      <AccountsContent />
    </Suspense>
  );
}
