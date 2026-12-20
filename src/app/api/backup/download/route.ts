import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth-helpers";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/services/audit";
import { createBackupZipBuffer } from "@/lib/services/backup";

export async function GET() {
  const user = await getCurrentUser();
  if (!user || user.role !== "OWNER") {
    return NextResponse.json({ error: "অনুমতি নেই" }, { status: 403 });
  }

  const { buffer, filename, manifest } = await createBackupZipBuffer();

  await writeAuditLog(db, {
    userId: user.id,
    action: "BACKUP_DOWNLOAD",
    entity: "Database",
    entityId: filename,
    after: {
      filename,
      exportedAt: manifest.exportedAt,
      tableCount: Object.keys(manifest.rowCounts).length,
    },
  });

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
