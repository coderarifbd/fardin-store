import { Suspense } from "react";
import { DashboardShell } from "@/components/layout/dashboard-shell";
import { requireUser } from "@/lib/auth-helpers";
import { dhakaNow, formatDateBn } from "@/lib/dates";
import { getShopName } from "@/lib/services/setting";

async function DashboardLayoutInner({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const shopName = await getShopName();
  const currentDateBn = formatDateBn(dhakaNow());

  return (
    <DashboardShell
      user={{ id: user.id, name: user.name, role: user.role }}
      shopName={shopName}
      currentDateBn={currentDateBn}
    >
      {children}
    </DashboardShell>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-muted/30 text-sm text-muted-foreground">
          লোড হচ্ছে...
        </div>
      }
    >
      <DashboardLayoutInner>{children}</DashboardLayoutInner>
    </Suspense>
  );
}
