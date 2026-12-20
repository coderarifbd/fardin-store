import { Suspense } from "react";
import { PartiesTable } from "@/components/tables/parties-table";
import { requirePageRole } from "@/lib/auth-helpers";
import { listCustomers, PARTIES_PAGE_SIZE } from "@/lib/services/party";

interface CustomersPageProps {
  searchParams: Promise<{
    q?: string;
    due?: string;
    status?: string;
    page?: string;
  }>;
}

async function CustomersContent({ searchParams }: CustomersPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const sp = await searchParams;

  const search = sp.q ?? "";
  const dueOnly = sp.due === "1";
  const status =
    sp.status === "active" || sp.status === "inactive" ? sp.status : "all";
  const page = Math.max(1, Number(sp.page) || 1);

  const result = await listCustomers({
    search,
    dueOnly,
    status,
    page,
    pageSize: PARTIES_PAGE_SIZE,
  });

  const isManagerPlus = user.role === "OWNER" || user.role === "MANAGER";

  return (
    <PartiesTable
      partyType="CUSTOMER"
      items={result.items}
      total={result.total}
      page={result.page}
      totalPages={result.totalPages}
      totalBalance={result.totalBalance}
      canAdd
      canEdit={isManagerPlus}
      canSetOpeningBalance={isManagerPlus}
      initialFilters={{ search, dueOnly, status }}
    />
  );
}

export default function CustomersPage(props: CustomersPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-80 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <CustomersContent searchParams={props.searchParams} />
    </Suspense>
  );
}
