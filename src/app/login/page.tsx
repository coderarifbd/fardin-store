import { Suspense } from "react";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/forms/login-form";
import { getCurrentUser } from "@/lib/auth-helpers";
import { getShopName } from "@/lib/services/setting";

async function LoginContent() {
  const user = await getCurrentUser();
  if (user) {
    redirect("/");
  }

  const shopName = await getShopName();
  return <LoginForm shopName={shopName} />;
}

export default function LoginPage() {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-muted/40 p-4">
      <Suspense
        fallback={
          <div className="h-80 w-full max-w-sm animate-pulse rounded-xl border bg-card" />
        }
      >
        <LoginContent />
      </Suspense>
    </main>
  );
}
