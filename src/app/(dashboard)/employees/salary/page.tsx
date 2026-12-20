import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { SalaryView } from "@/components/employees/salary-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { getMonthlySalarySheet } from "@/lib/services/salary";
import { getShopInfo } from "@/lib/services/setting";

interface SalaryPageProps {
  searchParams: Promise<{ month?: string }>;
}

async function SalaryContent({ searchParams }: SalaryPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;
  const curMonth = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM");
  const ymRegex = /^\d{4}-(0[1-9]|1[0-2])$/;
  const month = sp.month && ymRegex.test(sp.month) ? sp.month : curMonth;

  const [sheet, shop] = await Promise.all([
    getMonthlySalarySheet(month),
    getShopInfo(),
  ]);

  return (
    <SalaryView
      key={month}
      sheet={sheet}
      shop={shop}
      isOwner={user.role === "OWNER"}
    />
  );
}

export default function SalaryPage(props: SalaryPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SalaryContent searchParams={props.searchParams} />
    </Suspense>
  );
}
