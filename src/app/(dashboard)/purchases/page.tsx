import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import { PurchasesTable } from "@/components/tables/purchases-table";
import type { DocStatus } from "@/generated/prisma/client";
import { requirePageRole } from "@/lib/auth-helpers";
import { dayRange, DHAKA_TZ, dhakaNow, monthRange } from "@/lib/dates";
import { db } from "@/lib/db";
import { measurePageLoad } from "@/lib/perf";
import { listPurchases, PURCHASES_PAGE_SIZE } from "@/lib/services/purchase";

interface PurchasesPageProps {
  searchParams: Promise<{
    from?: string;
    to?: string;
    supplier?: string;
    status?: string;
    q?: string;
    page?: string;
  }>;
}

async function PurchasesContent({ searchParams }: PurchasesPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;

  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const now = dhakaNow();
  const year = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const month = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const defaultRange = monthRange(year, month);

  const from =
    sp.from && ymdRegex.test(sp.from)
      ? sp.from
      : formatInTimeZone(defaultRange.start, DHAKA_TZ, "yyyy-MM-dd");
  const to =
    sp.to && ymdRegex.test(sp.to)
      ? sp.to
      : formatInTimeZone(defaultRange.end, DHAKA_TZ, "yyyy-MM-dd");

  const supplierId = sp.supplier ?? "";
  const status: "ALL" | DocStatus =
    sp.status === "POSTED" || sp.status === "DRAFT" || sp.status === "CANCELLED"
      ? sp.status
      : "ALL";
  const search = sp.q ?? "";
  const page = Math.max(1, Number(sp.page) || 1);

  const [result, suppliers] = await measurePageLoad("/purchases", () =>
    Promise.all([
      listPurchases({
        range: {
          start: dayRange(from).start,
          end: dayRange(to).end,
        },
        supplierId: supplierId || undefined,
        status,
        search,
        page,
        pageSize: PURCHASES_PAGE_SIZE,
      }),
      db.supplier.findMany({
        select: { id: true, name: true, phone: true },
        orderBy: { name: "asc" },
      }),
    ]),
  );

  return (
    <PurchasesTable
      items={result.items}
      totalCount={result.totalCount}
      page={result.page}
      totalPages={result.totalPages}
      sumTotal={result.sumTotal}
      sumPaid={result.sumPaid}
      sumDue={result.sumDue}
      suppliers={suppliers}
      initialFilters={{ from, to, supplierId, status, search }}
    />
  );
}

export default function PurchasesPage(props: PurchasesPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <PurchasesContent searchParams={props.searchParams} />
    </Suspense>
  );
}
