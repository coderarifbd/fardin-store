import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { EmployeesListView } from "@/components/employees/employees-list-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { measurePageLoad } from "@/lib/perf";
import { listEmployees } from "@/lib/services/employees";

interface EmployeesPageProps {
  searchParams: Promise<{ q?: string; inactive?: string }>;
}

async function EmployeesContent({ searchParams }: EmployeesPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;
  const search = sp.q?.trim() ?? "";
  const showInactive = sp.inactive === "1";

  const data = await measurePageLoad("/employees", () =>
    listEmployees({ showInactive, search }),
  );
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  return (
    <EmployeesListView
      items={data.items}
      users={data.users}
      accounts={data.accounts}
      totalMonthlySalary={data.totalMonthlySalary}
      totalOutstandingAdvance={data.totalOutstandingAdvance}
      todayYmd={todayYmd}
      showInactive={showInactive}
      initialSearch={search}
    />
  );
}

export default function EmployeesPage(props: EmployeesPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <EmployeesContent searchParams={props.searchParams} />
    </Suspense>
  );
}
