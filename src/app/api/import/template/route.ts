import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth-helpers";
import {
  generateImportTemplate,
  type ImportEntityType,
} from "@/lib/services/import";

const VALID_TYPES = new Set<ImportEntityType>([
  "products",
  "customers",
  "suppliers",
]);

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user || user.role !== "OWNER") {
    return NextResponse.json({ error: "অনুমতি নেই" }, { status: 403 });
  }

  const rawType = req.nextUrl.searchParams.get("type") ?? "products";
  const type: ImportEntityType = VALID_TYPES.has(rawType as ImportEntityType)
    ? (rawType as ImportEntityType)
    : "products";

  const buffer = await generateImportTemplate(type);

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="fardin-store-template-${type}.xlsx"`,
      "Cache-Control": "no-store",
    },
  });
}
