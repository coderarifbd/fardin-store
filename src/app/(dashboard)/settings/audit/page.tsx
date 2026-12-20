import { Suspense } from "react";
import { AuditLogView } from "@/components/settings/audit-log-view";
import { requirePageRole } from "@/lib/auth-helpers";
import {
  getAuditFilterOptions,
  listAuditLogs,
} from "@/lib/services/audit";

interface AuditPageProps {
  searchParams: Promise<{
    userId?: string;
    action?: string;
    entity?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}

async function AuditContent({ searchParams }: AuditPageProps) {
  await requirePageRole("OWNER");
  const sp = await searchParams;

  const filters = {
    userId: sp.userId?.trim() || "",
    action: sp.action?.trim() || "",
    entity: sp.entity?.trim() || "",
    from: sp.from?.trim() || "",
    to: sp.to?.trim() || "",
  };
  const page = Math.max(1, Number.parseInt(sp.page ?? "1", 10) || 1);

  const [result, options] = await Promise.all([
    listAuditLogs({
      userId: filters.userId || undefined,
      action: filters.action || undefined,
      entity: filters.entity || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
      page,
    }),
    getAuditFilterOptions(),
  ]);

  return (
    <AuditLogView
      key={`${filters.userId}-${filters.action}-${filters.entity}-${filters.from}-${filters.to}-${page}`}
      result={result}
      options={options}
      filters={filters}
    />
  );
}

export default function AuditLogPage(props: AuditPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-48 animate-pulse rounded-lg bg-muted" />
          <div className="h-28 animate-pulse rounded-xl border bg-card" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <AuditContent searchParams={props.searchParams} />
    </Suspense>
  );
}
