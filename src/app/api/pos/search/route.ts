import { NextResponse, type NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth-helpers";
import { smartSearchProducts } from "@/lib/services/product-search";

export async function GET(request: NextRequest) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "লগইন প্রয়োজন" }, { status: 401 });
  }

  const q = request.nextUrl.searchParams.get("q")?.trim() ?? "";
  if (!q) {
    return NextResponse.json({ products: [] });
  }

  const products = await smartSearchProducts(q, {
    mode: "pos",
    activeOnly: true,
    limit: 20,
    actorRole: user.role,
  });
  return NextResponse.json({ products });
}
