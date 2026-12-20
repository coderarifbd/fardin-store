import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/services/audit";
import { exportSuppliersExcel } from "@/lib/services/export";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "OWNER" && user.role !== "MANAGER")) {
    return NextResponse.json({ error: "অনুমতি নেই" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope") === "filtered" ? "filtered" : "all";
  const filters = {
    search: sp.get("q") ?? undefined,
    dueOnly: sp.get("due") === "1",
    showInactive: sp.get("inactive") === "1",
  };

  const { buffer, filename, rowCount } = await exportSuppliersExcel({
    scope,
    filters,
    actorRole: user.role,
  });

  await writeAuditLog(db, {
    userId: user.id,
    action: "EXCEL_EXPORT",
    entity: "Supplier",
    entityId: filename,
    after: {
      scope,
      rowCount,
      filters: scope === "filtered" ? filters : null,
    },
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
