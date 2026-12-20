import { Suspense } from "react";
import { notFound } from "next/navigation";
import { formatInTimeZone } from "date-fns-tz";
import { PartyStatement } from "@/components/print/party-statement";
import { requirePageRole } from "@/lib/auth-helpers";
import { dayRange, DHAKA_TZ, dhakaNow, monthRange } from "@/lib/dates";
import { getSupplierDetail } from "@/lib/services/party";
import { getPartyRecentPayments } from "@/lib/services/payments";
import { getShopInfo } from "@/lib/services/setting";

interface SupplierDetailPageProps {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ from?: string; to?: string }>;
}

function resolveDateRange(fromParam?: string, toParam?: string) {
  const ymdRegex = /^\d{4}-\d{2}-\d{2}$/;
  const now = dhakaNow();
  const year = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const month = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const defaultRange = monthRange(year, month);

  const fromYmd =
    fromParam && ymdRegex.test(fromParam)
      ? fromParam
      : formatInTimeZone(defaultRange.start, DHAKA_TZ, "yyyy-MM-dd");
  const toYmd =
    toParam && ymdRegex.test(toParam)
      ? toParam
      : formatInTimeZone(defaultRange.end, DHAKA_TZ, "yyyy-MM-dd");

  return {
    fromYmd,
    toYmd,
    range: {
      start: dayRange(fromYmd).start,
      end: dayRange(toYmd).end,
    },
  };
}

async function SupplierDetailContent({
  params,
  searchParams,
}: SupplierDetailPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const { fromYmd, toYmd, range } = resolveDateRange(sp.from, sp.to);

  const [supplier, shop] = await Promise.all([
    getSupplierDetail(id, range),
    getShopInfo(),
  ]);

  if (!supplier) {
    notFound();
  }

  const recentPayments = await getPartyRecentPayments("SUPPLIER", id, {
    name: supplier.name,
    phone: supplier.phone,
    address: supplier.address,
    balance: supplier.balance,
  });

  return (
    <PartyStatement
      partyType="SUPPLIER"
      party={supplier}
      shop={shop}
      fromYmd={fromYmd}
      toYmd={toYmd}
      recentPayments={recentPayments}
      canCancelPayments
    />
  );
}

export default function SupplierDetailPage(props: SupplierDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-72 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SupplierDetailContent
        params={props.params}
        searchParams={props.searchParams}
      />
    </Suspense>
  );
}
