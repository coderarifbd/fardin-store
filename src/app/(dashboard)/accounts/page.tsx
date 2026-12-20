import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { Banknote } from "lucide-react";
import { AccountsDashboard } from "@/components/accounts/accounts-dashboard";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { formatBDT } from "@/lib/money";
import { measurePageLoad } from "@/lib/perf";
import {
  getTodayCashSummary,
  listAccountsWithTodaySummary,
} from "@/lib/services/accounts";

async function AccountsContent() {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");

  // CASHIER sees NO account balances except "আজকের ক্যাশ"
  if (user.role === "CASHIER") {
    const cash = await measurePageLoad("/accounts (cashier)", () =>
      getTodayCashSummary(),
    );
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">আজকের ক্যাশ</h1>
          <p className="text-sm text-muted-foreground">
            আজকের নগদ জমা ও প্রদানের সারসংক্ষেপ
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Banknote className="size-5 text-emerald-600" />
              আজকের ক্যাশ লেনদেন
            </CardTitle>
            <CardDescription>
              {cash.cashAccountNames.length > 0
                ? cash.cashAccountNames.join(", ")
                : "ক্যাশ অ্যাকাউন্ট"}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">আজকের জমা (IN)</p>
              <p className="mt-1 tabular-nums text-lg font-bold text-emerald-700 dark:text-emerald-400">
                {formatBDT(cash.todayIn)}
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">আজকের প্রদান (OUT)</p>
              <p className="mt-1 tabular-nums text-lg font-bold text-destructive">
                {formatBDT(cash.todayOut)}
              </p>
            </div>
            <div className="rounded-lg border p-3">
              <p className="text-xs text-muted-foreground">আজকের নিট ক্যাশ</p>
              <p className="mt-1 tabular-nums text-lg font-bold">
                {formatBDT(cash.todayNet)}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  const accounts = await measurePageLoad("/accounts", () =>
    listAccountsWithTodaySummary(),
  );
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  return (
    <AccountsDashboard
      accounts={accounts}
      isOwner={user.role === "OWNER"}
      todayYmd={todayYmd}
    />
  );
}

export default function AccountsPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="h-36 animate-pulse rounded-xl border bg-card" />
            <div className="h-36 animate-pulse rounded-xl border bg-card" />
            <div className="h-36 animate-pulse rounded-xl border bg-card" />
            <div className="h-36 animate-pulse rounded-xl border bg-card" />
          </div>
        </div>
      }
    >
      <AccountsContent />
    </Suspense>
  );
}
