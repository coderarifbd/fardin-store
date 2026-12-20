import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { LoginForm } from "@/components/forms/login-form";
import { getCurrentUser } from "@/lib/auth-helpers";
import { getShopName } from "@/lib/services/setting";

interface LoginPageProps {
  searchParams: Promise<{ expired?: string }>;
}

async function LoginContent({ searchParams }: LoginPageProps) {
  await connection();
  const [user, sp] = await Promise.all([getCurrentUser(), searchParams]);
  if (user) {
    redirect("/");
  }

  const shopName = await getShopName();
  return <LoginForm shopName={shopName} sessionExpired={sp.expired === "1"} />;
}

export default function LoginPage(props: LoginPageProps) {
  return (
    <main className="flex min-h-screen flex-1 items-center justify-center bg-muted/40 p-4">
      <Suspense
        fallback={
          <div className="h-80 w-full max-w-sm animate-pulse rounded-xl border bg-card" />
        }
      >
        <LoginContent searchParams={props.searchParams} />
      </Suspense>
    </main>
  );
}
