"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  tableFeatures,
  useTable,
  type ColumnDef,
} from "@tanstack/react-table";
import {
  ChevronDown,
  Download,
  Eye,
  FolderTree,
  Loader2,
  Pencil,
  Plus,
  Power,
  Ruler,
  Search,
  Tag,
} from "lucide-react";
import { toast } from "sonner";
import { toggleProductActiveAction } from "@/actions/product";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LinkButton } from "@/components/ui/link-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type { BrandListItem, CategoryListItem } from "@/lib/services/catalog";
import type { ProductListItem } from "@/lib/services/product";

const features = tableFeatures({});

interface ProductsTableProps {
  items: ProductListItem[];
  total: number;
  page: number;
  totalPages: number;
  canManage: boolean;
  categories: CategoryListItem[];
  brands: BrandListItem[];
  initialFilters: {
    search: string;
    categoryId: string;
    brandId: string;
    status: "all" | "active" | "inactive";
    lowStock: boolean;
  };
}

const STATUS_LABELS: Record<"all" | "active" | "inactive", string> = {
  all: "সব স্ট্যাটাস",
  active: "সক্রিয়",
  inactive: "নিষ্ক্রিয়",
};

export function ProductsTable({
  items,
  total,
  page,
  totalPages,
  canManage,
  categories,
  brands,
  initialFilters,
}: ProductsTableProps) {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [, startToggle] = useTransition();

  const buildUrl = (
    overrides: Partial<{
      search: string;
      categoryId: string;
      brandId: string;
      status: "all" | "active" | "inactive";
      lowStock: boolean;
      page: number;
    }>,
  ) => {
    const next = {
      search: overrides.search ?? initialFilters.search,
      categoryId: overrides.categoryId ?? initialFilters.categoryId,
      brandId: overrides.brandId ?? initialFilters.brandId,
      status: overrides.status ?? initialFilters.status,
      lowStock: overrides.lowStock ?? initialFilters.lowStock,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.categoryId) qs.set("category", next.categoryId);
    if (next.brandId) qs.set("brand", next.brandId);
    if (next.status !== "all") qs.set("status", next.status);
    if (next.lowStock) qs.set("lowStock", "1");
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `/products?${query}` : "/products";
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    router.push(buildUrl({ search: searchInput, page: 1 }));
  };

  const [confirmDeactivate, setConfirmDeactivate] =
    useState<ProductListItem | null>(null);

  const executeToggleActive = (product: ProductListItem) => {
    const nextActive = !product.isActive;
    setTogglingId(product.id);
    startToggle(async () => {
      const result = await toggleProductActiveAction(product.id, nextActive);
      setTogglingId(null);
      setConfirmDeactivate(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        nextActive
          ? "প্রোডাক্ট সক্রিয় করা হয়েছে"
          : "প্রোডাক্ট নিষ্ক্রিয় করা হয়েছে",
      );
      router.refresh();
    });
  };

  const handleToggleActive = (product: ProductListItem) => {
    if (product.isActive) {
      setConfirmDeactivate(product);
      return;
    }
    executeToggleActive(product);
  };

  const columns = useMemo<ColumnDef<typeof features, ProductListItem>[]>(
    () => [
      {
        id: "sku",
        header: "SKU",
        cell: ({ row }) => (
          <span className="tabular-nums text-xs">{row.original.sku}</span>
        ),
      },
      {
        id: "name",
        header: "নাম",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="min-w-[140px]">
              <Link
                href={`/products/${p.id}`}
                className="font-medium hover:underline"
              >
                {p.nameBn || p.name}
              </Link>
              {p.nameBn && (
                <div className="text-xs text-muted-foreground">{p.name}</div>
              )}
            </div>
          );
        },
      },
      {
        id: "category",
        header: "ক্যাটাগরি",
        cell: ({ row }) => (
          <span className="text-sm">{row.original.categoryName}</span>
        ),
      },
      {
        id: "brand",
        header: "ব্র্যান্ড",
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground">
            {row.original.brandName ?? "—"}
          </span>
        ),
      },
      {
        id: "stock",
        header: "স্টক",
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-sm font-medium">{p.stockDisplay}</span>
              {p.isLowStock && (
                <Badge variant="destructive">কম স্টক</Badge>
              )}
            </div>
          );
        },
      },
      {
        id: "salePrice",
        header: "বিক্রয় মূল্য",
        cell: ({ row }) => {
          const p = row.original;
          return p.baseSalePrice ? (
            <span className="text-sm">
              {formatBDTBn(p.baseSalePrice)}{" "}
              <span className="text-xs text-muted-foreground">
                /{p.baseUnitNameBn}
              </span>
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">—</span>
          );
        },
      },
      {
        id: "status",
        header: "স্ট্যাটাস",
        cell: ({ row }) => (
          <Badge variant={row.original.isActive ? "secondary" : "outline"}>
            {row.original.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
          </Badge>
        ),
      },
      {
        id: "actions",
        header: () => <span className="block text-right">অ্যাকশন</span>,
        cell: ({ row }) => {
          const p = row.original;
          return (
            <div className="flex justify-end gap-1">
              <LinkButton
                variant="outline"
                size="sm"
                href={`/products/${p.id}`}
                title="বিস্তারিত দেখুন"
              >
                <Eye className="size-3.5" />
                <span className="hidden xl:inline">দেখুন</span>
              </LinkButton>
              {canManage && (
                <>
                  <LinkButton
                    variant="outline"
                    size="sm"
                    href={`/products/${p.id}/edit`}
                    title="সম্পাদনা করুন"
                  >
                    <Pencil className="size-3.5" />
                    <span className="hidden xl:inline">এডিট</span>
                  </LinkButton>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={togglingId === p.id}
                    onClick={() => handleToggleActive(p)}
                    title={p.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                  >
                    {togglingId === p.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Power
                        className={
                          p.isActive
                            ? "size-3.5 text-destructive"
                            : "size-3.5 text-emerald-600"
                        }
                      />
                    )}
                  </Button>
                </>
              )}
            </div>
          );
        },
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canManage, togglingId],
  );

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const selectedCategoryLabel = initialFilters.categoryId
    ? (() => {
        const c = categories.find((x) => x.id === initialFilters.categoryId);
        return c ? (c.parentName ? `${c.parentName} → ${c.name}` : c.name) : "সব ক্যাটাগরি";
      })()
    : "সব ক্যাটাগরি";

  const selectedBrandLabel = initialFilters.brandId
    ? (brands.find((b) => b.id === initialFilters.brandId)?.name ?? "সব ব্র্যান্ড")
    : "সব ব্র্যান্ড";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">প্রোডাক্ট</h1>
          <p className="text-sm text-muted-foreground">
            দোকানের সকল পণ্য ও স্টক তালিকা
          </p>
        </div>

        {canManage && (
          <div className="flex flex-wrap gap-2">
            <LinkButton
              variant="outline"
              size="sm"
              href="/products/categories"
            >
              <FolderTree className="mr-1.5 size-4" />
              ক্যাটাগরি
            </LinkButton>
            <LinkButton
              variant="outline"
              size="sm"
              href="/products/brands"
            >
              <Tag className="mr-1.5 size-4" />
              ব্র্যান্ড
            </LinkButton>
            <LinkButton
              variant="outline"
              size="sm"
              href="/settings/units"
            >
              <Ruler className="mr-1.5 size-4" />
              ইউনিট
            </LinkButton>
            <DropdownMenu>
              <DropdownMenuTrigger
                render={<Button type="button" variant="outline" size="sm" />}
              >
                <Download className="mr-1.5 size-4" />
                এক্সপোর্ট
                <ChevronDown className="ml-1 size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  nativeButton={false}
                  render={<a href="/api/export/products?scope=all" download />}
                >
                  সব পণ্য (.xlsx)
                </DropdownMenuItem>
                <DropdownMenuItem
                  nativeButton={false}
                  render={
                    <a
                      href={(() => {
                        const qs = new URLSearchParams({ scope: "filtered" });
                        if (initialFilters.search.trim()) {
                          qs.set("q", initialFilters.search.trim());
                        }
                        if (initialFilters.categoryId) {
                          qs.set("category", initialFilters.categoryId);
                        }
                        if (initialFilters.brandId) {
                          qs.set("brand", initialFilters.brandId);
                        }
                        if (initialFilters.status !== "all") {
                          qs.set("status", initialFilters.status);
                        }
                        if (initialFilters.lowStock) {
                          qs.set("lowStock", "1");
                        }
                        return `/api/export/products?${qs.toString()}`;
                      })()}
                      download
                    />
                  }
                >
                  বর্তমান ফিল্টার (.xlsx)
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <LinkButton href="/products/new">
              <Plus className="mr-1.5 size-4" />
              নতুন প্রোডাক্ট
            </LinkButton>
          </div>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            প্রোডাক্ট তালিকা ({toBanglaDigits(String(total))})
          </CardTitle>

          <div className="mt-3 flex flex-col gap-2">
            <form onSubmit={handleSearchSubmit} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="নাম, SKU বা বারকোড দিয়ে খুঁজুন..."
                  className="pl-8"
                />
              </div>
              <Button type="submit" variant="secondary">
                খুঁজুন
              </Button>
            </form>

            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={initialFilters.categoryId || "__ALL__"}
                onValueChange={(val) => {
                  router.push(
                    buildUrl({
                      categoryId: val === "__ALL__" ? "" : (val ?? ""),
                      page: 1,
                    }),
                  );
                }}
              >
                <SelectTrigger className="w-full sm:w-48">
                  <span className="truncate">{selectedCategoryLabel}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব ক্যাটাগরি</SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.parentName ? `${c.parentName} → ${c.name}` : c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={initialFilters.brandId || "__ALL__"}
                onValueChange={(val) => {
                  router.push(
                    buildUrl({
                      brandId: val === "__ALL__" ? "" : (val ?? ""),
                      page: 1,
                    }),
                  );
                }}
              >
                <SelectTrigger className="w-full sm:w-40">
                  <span className="truncate">{selectedBrandLabel}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব ব্র্যান্ড</SelectItem>
                  {brands.map((b) => (
                    <SelectItem key={b.id} value={b.id}>
                      {b.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <Select
                value={initialFilters.status}
                onValueChange={(val) => {
                  if (val) {
                    router.push(
                      buildUrl({
                        status: val as "all" | "active" | "inactive",
                        page: 1,
                      }),
                    );
                  }
                }}
              >
                <SelectTrigger className="w-full sm:w-36">
                  <span>{STATUS_LABELS[initialFilters.status]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">সব স্ট্যাটাস</SelectItem>
                  <SelectItem value="active">সক্রিয়</SelectItem>
                  <SelectItem value="inactive">নিষ্ক্রিয়</SelectItem>
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant={initialFilters.lowStock ? "destructive" : "outline"}
                size="sm"
                onClick={() =>
                  router.push(
                    buildUrl({ lowStock: !initialFilters.lowStock, page: 1 }),
                  )
                }
              >
                কম স্টক
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center">
              <p className="text-sm font-medium">কোনো প্রোডাক্ট পাওয়া যায়নি</p>
              <p className="mt-1 text-xs text-muted-foreground">
                ফিল্টার পরিবর্তন করুন অথবা নতুন প্রোডাক্ট যোগ করুন।
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  {table.getHeaderGroups().map((headerGroup) => (
                    <TableRow key={headerGroup.id}>
                      {headerGroup.headers.map((header) => (
                        <TableHead key={header.id}>
                          {header.isPlaceholder ? null : (
                            <table.FlexRender header={header} />
                          )}
                        </TableHead>
                      ))}
                    </TableRow>
                  ))}
                </TableHeader>
                <TableBody>
                  {table.getRowModel().rows.map((row) => (
                    <TableRow key={row.id}>
                      {row.getAllCells().map((cell) => (
                        <TableCell key={cell.id}>
                          <table.FlexRender cell={cell} />
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                পৃষ্ঠা {toBanglaDigits(String(page))} /{" "}
                {toBanglaDigits(String(totalPages))}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => router.push(buildUrl({ page: page - 1 }))}
                >
                  আগের পৃষ্ঠা
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages}
                  onClick={() => router.push(buildUrl({ page: page + 1 }))}
                >
                  পরের পৃষ্ঠা
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivate(null);
        }}
        title="প্রোডাক্ট নিষ্ক্রিয় করবেন?"
        description={`"${confirmDeactivate?.nameBn || confirmDeactivate?.name || ""}" নিষ্ক্রিয় করলে এটি নতুন বিক্রয় (POS) ও ক্রয়ে দেখাবে না, তবে পুরানো সব হিসাব ও স্টক ইতিহাস সংরক্ষিত থাকবে।`}
        confirmLabel="নিষ্ক্রিয় করুন"
        loading={Boolean(togglingId)}
        onConfirm={() => {
          if (confirmDeactivate) executeToggleActive(confirmDeactivate);
        }}
      />
    </div>
  );
}
