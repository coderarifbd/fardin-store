import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/services/audit";
import { exportProductsExcel } from "@/lib/services/export";

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || (user.role !== "OWNER" && user.role !== "MANAGER")) {
    return NextResponse.json({ error: "অনুমতি নেই" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const scope = sp.get("scope") === "filtered" ? "filtered" : "all";
  const statusParam = sp.get("status");
  const filters = {
    search: sp.get("q") ?? undefined,
    categoryId: sp.get("category") ?? undefined,
    brandId: sp.get("brand") ?? undefined,
    status:
      statusParam === "active" || statusParam === "inactive"
        ? (statusParam as "active" | "inactive")
        : ("all" as const),
    lowStock: sp.get("lowStock") === "1",
  };

  const { buffer, filename, rowCount } = await exportProductsExcel({
    scope,
    filters,
    actorRole: user.role,
  });

  await writeAuditLog(db, {
    userId: user.id,
    action: "EXCEL_EXPORT",
    entity: "Product",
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
