import { Suspense } from "react";
import { PartiesTable } from "@/components/tables/parties-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listSuppliers, PARTIES_PAGE_SIZE } from "@/lib/services/party";

interface SuppliersPageProps {
  searchParams: Promise<{
    q?: string;
    due?: string;
    status?: string;
    page?: string;
  }>;
}

async function SuppliersContent({ searchParams }: SuppliersPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;

  const search = sp.q ?? "";
  const dueOnly = sp.due === "1";
  const status =
    sp.status === "active" || sp.status === "inactive" ? sp.status : "all";
  const page = Math.max(1, Number(sp.page) || 1);

  const result = await listSuppliers({
    search,
    dueOnly,
    status,
    page,
    pageSize: PARTIES_PAGE_SIZE,
  });

  return (
    <PartiesTable
      partyType="SUPPLIER"
      items={result.items}
      total={result.total}
      page={result.page}
      totalPages={result.totalPages}
      totalBalance={result.totalBalance}
      canAdd
      canEdit
      canSetOpeningBalance
      initialFilters={{ search, dueOnly, status }}
    />
  );
}

export default function SuppliersPage(props: SuppliersPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <SuppliersContent searchParams={props.searchParams} />
    </Suspense>
  );
}
