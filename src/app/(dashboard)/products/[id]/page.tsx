import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Pencil } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/link-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { requirePageRole } from "@/lib/auth-helpers";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, mul, round2, toBanglaDigits, toDec } from "@/lib/money";
import { getProductDetail } from "@/lib/services/product";
import { MOVEMENT_TYPE_LABELS_BN } from "@/lib/services/stock";

interface ProductDetailPageProps {
  params: Promise<{ id: string }>;
}

async function ProductDetailContent({ params }: ProductDetailPageProps) {
  const user = await requirePageRole("OWNER", "MANAGER", "CASHIER");
  const { id } = await params;

  const product = await getProductDetail(id, user.role);
  if (!product) {
    notFound();
  }

  const canSeeCost = user.role !== "CASHIER";
  const canEdit = user.role === "OWNER" || user.role === "MANAGER";
  const baseUnitRow = product.units.find((u) => u.unitId === product.baseUnitId);
  const baseSalePrice = baseUnitRow?.salePrice ?? null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/products"
            aria-label="প্রোডাক্ট তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {product.nameBn || product.name}
              </h1>
              <Badge variant={product.isActive ? "secondary" : "outline"}>
                {product.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
              </Badge>
              {product.isLowStock && (
                <Badge variant="destructive">কম স্টক</Badge>
              )}
            </div>
            {product.nameBn && (
              <p className="text-sm text-muted-foreground">{product.name}</p>
            )}
          </div>
        </div>

        {canEdit && (
          <LinkButton href={`/products/${product.id}/edit`}>
            <Pencil className="mr-1.5 size-4" />
            সম্পাদনা করুন
          </LinkButton>
        )}
      </div>

      {/* Info & Stock Cards */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">প্রোডাক্ট তথ্য</CardTitle>
            <CardDescription>Product Information</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <p className="text-xs text-muted-foreground">SKU</p>
              <p className="tabular-nums font-medium">{product.sku}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">বারকোড</p>
              <p className="tabular-nums font-medium">{product.barcode ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">ক্যাটাগরি</p>
              <p className="font-medium">{product.categoryName}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">ব্র্যান্ড</p>
              <p className="font-medium">{product.brandName ?? "—"}</p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">বেস ইউনিট</p>
              <p className="font-medium">
                {product.baseUnitNameBn} ({product.baseUnitSymbol})
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">সর্বনিম্ন স্টক</p>
              <p className="font-medium">
                {toBanglaDigits(product.minStock)} {product.baseUnitNameBn}
              </p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">বর্তমান স্টক</CardTitle>
            <CardDescription>Current Stock Summary</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <p className="text-xs text-muted-foreground">মোট স্টক</p>
              <p className="text-2xl font-bold">{product.stockDisplay}</p>
              <p className="text-xs text-muted-foreground">
                বেস পরিমাণ: {toBanglaDigits(product.stockQty)}{" "}
                {product.baseUnitNameBn}
              </p>
            </div>

            {canSeeCost && (
              <div className="grid grid-cols-2 gap-3 border-t pt-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">
                    গড় ক্রয়মূল্য (প্রতি {product.baseUnitNameBn})
                  </p>
                  <p className="font-semibold">
                    {product.avgCost ? formatBDTBn(product.avgCost) : "—"}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">স্টক মূল্য</p>
                  <p className="font-semibold">
                    {product.stockValue ? formatBDTBn(product.stockValue) : "—"}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Units & Prices Table */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">ইউনিট ও দাম</CardTitle>
          <CardDescription>Units & Pricing</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>ইউনিট</TableHead>
                  <TableHead>রূপান্তর (ফ্যাক্টর)</TableHead>
                  <TableHead>বিক্রয় মূল্য</TableHead>
                  {canSeeCost && <TableHead>ক্রয় মূল্য</TableHead>}
                  <TableHead>ডিফল্ট</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {product.units.map((u) => {
                  const computedSale =
                    !u.salePrice && baseSalePrice
                      ? formatBDTBn(round2(mul(baseSalePrice, u.factor)))
                      : null;

                  return (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">
                        {u.unitNameBn}{" "}
                        <span className="text-xs text-muted-foreground">
                          ({u.unitName})
                        </span>
                      </TableCell>
                      <TableCell className="text-sm">
                        ১ {u.unitNameBn} = {toBanglaDigits(toDec(u.factor).toString())}{" "}
                        {product.baseUnitNameBn}
                      </TableCell>
                      <TableCell>
                        {u.salePrice ? (
                          <span className="font-medium">
                            {formatBDTBn(u.salePrice)}
                          </span>
                        ) : computedSale ? (
                          <span className="text-xs text-muted-foreground">
                            ~ {computedSale} (হিসাবকৃত)
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </TableCell>
                      {canSeeCost && (
                        <TableCell>
                          {u.purchasePrice ? (
                            <span>{formatBDTBn(u.purchasePrice)}</span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {u.unitId === product.baseUnitId && (
                            <Badge variant="outline">বেস</Badge>
                          )}
                          {u.isDefaultSale && (
                            <Badge variant="secondary">বিক্রয়</Badge>
                          )}
                          {u.isDefaultPurchase && (
                            <Badge variant="secondary">ক্রয়</Badge>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Price Change History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">মূল্য পরিবর্তনের ইতিহাস</CardTitle>
          <CardDescription>Sale Price Change History</CardDescription>
        </CardHeader>
        <CardContent>
          {product.priceHistory.length === 0 ? (
            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              এখনো কোনো বিক্রয় মূল্য পরিবর্তনের ইতিহাস নেই
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>তারিখ</TableHead>
                    <TableHead>ইউনিট</TableHead>
                    <TableHead className="text-right">পূর্বের মূল্য</TableHead>
                    <TableHead className="text-right">নতুন মূল্য</TableHead>
                    <TableHead>কে করেছেন</TableHead>
                    <TableHead>উৎস</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {product.priceHistory.map((ph) => (
                    <TableRow key={ph.id}>
                      <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                        {formatDateBn(ph.date, { withTime: true })}
                      </TableCell>
                      <TableCell className="font-medium">
                        {ph.unitNameBn}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-muted-foreground">
                        {ph.oldPrice ? formatBDTBn(ph.oldPrice) : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">
                        {ph.newPrice ? formatBDTBn(ph.newPrice) : "—"}
                      </TableCell>
                      <TableCell className="text-sm">
                        {ph.changedByName}
                      </TableCell>
                      <TableCell className="text-xs sm:text-sm">
                        {ph.sourceHref ? (
                          <Link
                            href={ph.sourceHref}
                            className="font-medium text-primary underline-offset-2 hover:underline"
                          >
                            {ph.sourceLabel}
                          </Link>
                        ) : (
                          <Badge variant="outline">{ph.sourceLabel}</Badge>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Stock Movement History */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">স্টক মুভমেন্ট ইতিহাস</CardTitle>
          <CardDescription>Stock Movement History</CardDescription>
        </CardHeader>
        <CardContent>
          {product.movements.length === 0 ? (
            <div className="rounded-lg border border-dashed py-8 text-center text-sm text-muted-foreground">
              এখনো কোনো স্টক মুভমেন্ট নেই
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>তারিখ</TableHead>
                    <TableHead>ধরন</TableHead>
                    <TableHead>পরিমাণ</TableHead>
                    <TableHead>পরবর্তী ব্যালেন্স</TableHead>
                    <TableHead>মন্তব্য</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {product.movements.map((m) => {
                    const qtyDec = toDec(m.qtyBase);
                    const isPositive = qtyDec.gt(0);
                    return (
                      <TableRow key={m.id}>
                        <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                          {formatDateBn(m.date, { withTime: true })}
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {MOVEMENT_TYPE_LABELS_BN[m.type]}
                          </Badge>
                        </TableCell>
                        <TableCell
                          className={
                            isPositive
                              ? "font-medium text-emerald-700 dark:text-emerald-400"
                              : "font-medium text-destructive"
                          }
                        >
                          {isPositive ? "+" : ""}
                          {toBanglaDigits(qtyDec.toString())}{" "}
                          {product.baseUnitNameBn}
                        </TableCell>
                        <TableCell className="font-medium">
                          {toBanglaDigits(toDec(m.balanceAfter).toString())}{" "}
                          {product.baseUnitNameBn}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {m.note ?? "—"}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function ProductDetailPage(props: ProductDetailPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-64 animate-pulse rounded-lg bg-muted" />
          <div className="h-72 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ProductDetailContent params={props.params} />
    </Suspense>
  );
}
