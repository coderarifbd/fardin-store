import { Suspense } from "react";
import { notFound } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { EmployeeDetailView } from "@/components/employees/employee-detail-view";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { getEmployeeMonthlyAttendance } from "@/lib/services/attendance";
import { getEmployeeDetail } from "@/lib/services/employees";
import { getShopInfo } from "@/lib/services/setting";

interface EmployeeDetailPageProps {
  params: Promise<{ id: string }>;
}

async function EmployeeDetailContent({ params }: EmployeeDetailPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const { id } = await params;
  const curMonth = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM");

  const [employee, monthlyAttendance, shop] = await Promise.all([
    getEmployeeDetail(id),
    getEmployeeMonthlyAttendance(id, curMonth),
    getShopInfo(),
  ]);

  if (!employee || !monthlyAttendance) {
    notFound();
  }

  return (
    <EmployeeDetailView
      employee={employee}
      monthlyAttendance={monthlyAttendance}
      shop={shop}
      backHref="/employees"
    />
  );
}

export default function EmployeeDetailPage(props: EmployeeDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <EmployeeDetailContent params={props.params} />
    </Suspense>
  );
}
