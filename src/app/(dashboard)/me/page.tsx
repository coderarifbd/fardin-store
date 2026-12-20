import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { UserCheck } from "lucide-react";
import { EmployeeDetailView } from "@/components/employees/employee-detail-view";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requirePageRole } from "@/lib/auth-helpers";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { getEmployeeMonthlyAttendance } from "@/lib/services/attendance";
import { getEmployeeByUserId } from "@/lib/services/employees";
import { getShopInfo } from "@/lib/services/setting";

async function MeContent() {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const curMonth = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM");

  const [employee, shop] = await Promise.all([
    getEmployeeByUserId(user.id),
    getShopInfo(),
  ]);

  if (!employee) {
    return (
      <div className="mx-auto max-w-lg">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <UserCheck className="size-4" />
              আমার প্রোফাইল ({user.name})
            </CardTitle>
            <CardDescription>
              কর্মচারী হাজিরা ও বেতন স্লিপ পোর্টাল
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            আপনার ইউজার অ্যাকাউন্টের সাথে এখনো কোনো কর্মচারী প্রোফাইল যুক্ত করা
            হয়নি। অনুগ্রহ করে মালিক বা ম্যানেজারের সাথে যোগাযোগ করুন।
          </CardContent>
        </Card>
      </div>
    );
  }

  const monthlyAttendance = await getEmployeeMonthlyAttendance(
    employee.id,
    curMonth,
  );

  if (!monthlyAttendance) {
    return null;
  }

  return (
    <EmployeeDetailView
      employee={employee}
      monthlyAttendance={monthlyAttendance}
      shop={shop}
      backHref=""
    />
  );
}

export default function MePage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <MeContent />
    </Suspense>
  );
}
