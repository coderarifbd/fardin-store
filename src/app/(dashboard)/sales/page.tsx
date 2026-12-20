import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { SalesTable } from "@/components/tables/sales-table";
import type { DocStatus } from "@/generated/prisma/client";
import { requirePageRole } from "@/lib/auth-helpers";
import { dayRange, DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { db } from "@/lib/db";
import { measurePageLoad } from "@/lib/perf";
import { listSales, SALES_PAGE_SIZE } from "@/lib/services/sale";

interface SalesPageProps {
  searchParams: Promise<{
    from?: string;
    to?: string;
    customer?: string;
    cashier?: string;
    status?: string;
    q?: string;
    page?: string;
  }>;
}

async function SalesContent({ searchParams }: SalesPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const sp = await searchParams;

  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const todayYmd = formatInTimeZone(dhakaNow(), DHAKA_TZ, "yyyy-MM-dd");

  const from = sp.from && ymdRegex.test(sp.from) ? sp.from : todayYmd;
  const to = sp.to && ymdRegex.test(sp.to) ? sp.to : todayYmd;
  const customerId = sp.customer ?? "";
  const cashierId = sp.cashier ?? "";
  const status: "ALL" | DocStatus =
    sp.status === "POSTED" || sp.status === "CANCELLED" ? sp.status : "ALL";
  const search = sp.q ?? "";
  const page = Math.max(1, Number(sp.page) || 1);
  const canManage = user.role === "OWNER" || user.role === "MANAGER";

  const [result, customers, cashiers] = await measurePageLoad("/sales", () =>
    Promise.all([
      listSales(
        {
          range: {
            start: dayRange(from).start,
            end: dayRange(to).end,
          },
          customerId: customerId || undefined,
          cashierId: canManage && cashierId ? cashierId : undefined,
          status,
          search,
          page,
          pageSize: SALES_PAGE_SIZE,
        },
        { id: user.id, role: user.role },
      ),
      db.customer.findMany({
        select: { id: true, name: true },
        orderBy: [{ isWalkIn: "desc" }, { name: "asc" }],
      }),
      canManage
        ? db.user.findMany({
            select: { id: true, name: true },
            orderBy: { name: "asc" },
          })
        : Promise.resolve([]),
    ]),
  );

  return (
    <SalesTable
      items={result.items}
      totalCount={result.totalCount}
      page={result.page}
      totalPages={result.totalPages}
      sumTotal={result.sumTotal}
      sumPaid={result.sumPaid}
      sumDue={result.sumDue}
      sumProfit={result.sumProfit}
      canManage={canManage}
      customers={customers}
      cashiers={cashiers}
      initialFilters={{ from, to, customerId, cashierId, status, search }}
    />
  );
}

export default function SalesPage(props: SalesPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SalesContent searchParams={props.searchParams} />
    </Suspense>
  );
}
