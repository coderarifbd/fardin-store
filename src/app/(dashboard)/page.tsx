import { Suspense } from "react";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requireUser } from "@/lib/auth-helpers";

async function WelcomeCard() {
  const user = await requireUser();

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle className="text-2xl font-bold">
          স্বাগতম, {user.name}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">
          ফারদিন স্টোর ম্যানেজমেন্ট ড্যাশবোর্ড
        </p>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="h-28 max-w-lg animate-pulse rounded-xl border bg-card" />
      }
    >
      <WelcomeCard />
    </Suspense>
  );
}
