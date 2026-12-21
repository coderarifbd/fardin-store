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
  Banknote,
  ChevronDown,
  Download,
  Eye,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
} from "lucide-react";
import { toast } from "sonner";
import {
  toggleCustomerActiveAction,
  toggleSupplierActiveAction,
} from "@/actions/party";
import { PartyFormDialog } from "@/components/forms/party-form-dialog";
import { PartyPaymentDialog } from "@/components/forms/party-payment-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { LinkButton } from "@/components/ui/link-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MobileFilterSheet } from "@/components/ui/mobile-filter-sheet";
import { SearchInput } from "@/components/ui/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBDT, toBanglaDigits, toDec } from "@/lib/money";
import type { PartyListItem } from "@/lib/services/party";

const features = tableFeatures({});

interface PartiesTableProps {
  partyType: "SUPPLIER" | "CUSTOMER";
  items: PartyListItem[];
  total: number;
  page: number;
  totalPages: number;
  totalBalance: string;
  canAdd: boolean;
  canEdit: boolean;
  canSetOpeningBalance: boolean;
  initialFilters: {
    search: string;
    dueOnly: boolean;
    showInactive: boolean;
  };
}

export function PartiesTable({
  partyType,
  items,
  total,
  page,
  totalPages,
  totalBalance,
  canAdd,
  canEdit,
  canSetOpeningBalance,
  initialFilters,
}: PartiesTableProps) {
  const router = useRouter();
  const isSupplier = partyType === "SUPPLIER";
  const basePath = isSupplier ? "/suppliers" : "/customers";
  const title = isSupplier ? "সাপ্লায়ার" : "কাস্টমার";
  const subtitle = isSupplier
    ? "সাপ্লায়ার তালিকা ও প্রদেয় হিসাব (Suppliers)"
    : "কাস্টমার তালিকা ও প্রাপ্য হিসাব (Customers)";
  const totalLabel = isSupplier
    ? "মোট প্রদেয় (সাপ্লায়ার বাকি)"
    : "মোট প্রাপ্য (কাস্টমার বাকি)";

  const [searchInput, setSearchInput] = useState(initialFilters.search);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<PartyListItem | null>(null);
  const [paymentPartyId, setPaymentPartyId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [, startToggle] = useTransition();

  const buildUrl = (
    overrides: Partial<{
      search: string;
      dueOnly: boolean;
      showInactive: boolean;
      page: number;
    }>,
  ) => {
    const next = {
      search: overrides.search ?? initialFilters.search,
      dueOnly: overrides.dueOnly ?? initialFilters.dueOnly,
      showInactive: overrides.showInactive ?? initialFilters.showInactive,
      page: overrides.page ?? 1,
    };

    const qs = new URLSearchParams();
    if (next.search.trim()) qs.set("q", next.search.trim());
    if (next.dueOnly) qs.set("due", "1");
    if (next.showInactive) qs.set("inactive", "1");
    if (next.page > 1) qs.set("page", String(next.page));

    const query = qs.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  const activeFilterCount =
    (initialFilters.dueOnly ? 1 : 0) + (initialFilters.showInactive ? 1 : 0);

  const exportEndpoint = isSupplier
    ? "/api/export/suppliers"
    : "/api/export/customers";
  const filteredExportHref = (() => {
    const qs = new URLSearchParams({ scope: "filtered" });
    if (initialFilters.search.trim()) qs.set("q", initialFilters.search.trim());
    if (initialFilters.dueOnly) qs.set("due", "1");
    if (initialFilters.showInactive) qs.set("inactive", "1");
    return `${exportEndpoint}?${qs.toString()}`;
  })();

  const [confirmDeactivate, setConfirmDeactivate] =
    useState<PartyListItem | null>(null);

  const executeToggleActive = (party: PartyListItem) => {
    const nextActive = !party.isActive;
    setTogglingId(party.id);
    startToggle(async () => {
      const result = isSupplier
        ? await toggleSupplierActiveAction(party.id, nextActive)
        : await toggleCustomerActiveAction(party.id, nextActive);
      setTogglingId(null);
      setConfirmDeactivate(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        nextActive
          ? `${title} সক্রিয় করা হয়েছে`
          : `${title} নিষ্ক্রিয় করা হয়েছে`,
      );
      router.refresh();
    });
  };

  const handleToggleActive = (party: PartyListItem) => {
    const nextActive = !party.isActive;
    if (!nextActive && !toDec(party.balance).isZero()) {
      toast.error(
        `বাকি/ব্যালেন্স শূন্য না হলে ${title} নিষ্ক্রিয় করা যাবে না`,
      );
      return;
    }
    if (!nextActive) {
      setConfirmDeactivate(party);
      return;
    }
    executeToggleActive(party);
  };

  const columns = useMemo<ColumnDef<typeof features, PartyListItem>[]>(
    () => [
      {
        id: "name",
        header: "নাম",
        cell: ({ row }) => (
          <Link
            href={`${basePath}/${row.original.id}`}
            className="font-medium hover:underline break-words"
          >
            <HighlightedText
              text={row.original.name}
              query={initialFilters.search}
            />
          </Link>
        ),
      },
      {
        id: "phone",
        header: "ফোন নম্বর",
        cell: ({ row }) => (
          <span className="tabular-nums text-xs sm:text-sm">
            {row.original.phone ? (
              <HighlightedText
                text={row.original.phone}
                query={initialFilters.search}
              />
            ) : (
              "—"
            )}
          </span>
        ),
      },
      {
        id: "address",
        header: "ঠিকানা",
        cell: ({ row }) => (
          <span className="text-sm text-muted-foreground break-words">
            {row.original.address ? (
              <HighlightedText
                text={row.original.address}
                query={initialFilters.search}
              />
            ) : (
              "—"
            )}
          </span>
        ),
      },
      {
        id: "balance",
        header: () => <span className="block text-right">বর্তমান বাকি</span>,
        cell: ({ row }) => {
          const bal = toDec(row.original.balance);
          const hasDue = bal.gt(0);
          return (
            <span
              className={
                hasDue
                  ? "block text-right font-semibold text-destructive"
                  : "block text-right font-medium"
              }
            >
              {formatBDT(bal)}
            </span>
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
              {p.isActive && toDec(p.balance).gt(0) && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => setPaymentPartyId(p.id)}
                  title={isSupplier ? "পরিশোধ" : "বাকি আদায়"}
                >
                  <Banknote className="size-3.5" />
                  <span className="hidden xl:inline">
                    {isSupplier ? "পরিশোধ" : "বাকি আদায়"}
                  </span>
                </Button>
              )}
              <LinkButton
                variant="outline"
                size="sm"
                href={`${basePath}/${p.id}`}
                title="লেজার ও বিস্তারিত দেখুন"
              >
                <Eye className="size-3.5" />
                <span className="hidden lg:inline">লেজার</span>
              </LinkButton>
              {canEdit && (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setEditing(p);
                      setDialogOpen(true);
                    }}
                    title="সম্পাদনা করুন"
                  >
                    <Pencil className="size-3.5" />
                    <span className="hidden lg:inline">এডিট</span>
                  </Button>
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
    [basePath, canEdit, togglingId, initialFilters.search],
  );

  const table = useTable({
    features,
    data: items,
    columns,
  });

  const totalBalDec = toDec(totalBalance);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          {canEdit && (
            <>
              <div className="hidden md:block">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={<Button type="button" variant="outline" />}
                  >
                    <Download className="mr-1.5 size-4" />
                    এক্সপোর্ট
                    <ChevronDown className="ml-1 size-3.5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<a href={`${exportEndpoint}?scope=all`} download />}
                    >
                      সব {title} (.xlsx)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<a href={filteredExportHref} download />}
                    >
                      বর্তমান ফিল্টার (.xlsx)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              <div className="md:hidden">
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11"
                        aria-label="অন্যান্য অপশন"
                      />
                    }
                  >
                    <MoreHorizontal className="size-5" />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-48">
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<a href={`${exportEndpoint}?scope=all`} download />}
                    >
                      <Download className="mr-2 size-4" />
                      সব {title} (.xlsx)
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      nativeButton={false}
                      render={<a href={filteredExportHref} download />}
                    >
                      <Download className="mr-2 size-4" />
                      বর্তমান ফিল্টার (.xlsx)
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </>
          )}

          {canAdd && (
            <Button
              onClick={() => {
                setEditing(null);
                setDialogOpen(true);
              }}
              className="h-11 md:h-9"
            >
              <Plus className="mr-1.5 size-4" />
              নতুন {title}
            </Button>
          )}
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between gap-2 text-base font-semibold">
            <span>
              {title} তালিকা ({toBanglaDigits(String(total))})
            </span>
            <span
              className={
                totalBalDec.gt(0)
                  ? "text-xs font-bold whitespace-nowrap tabular-nums text-destructive md:hidden"
                  : "text-xs font-semibold whitespace-nowrap tabular-nums text-muted-foreground md:hidden"
              }
            >
              মোট: {formatBDT(totalBalDec)}
            </span>
          </CardTitle>

          <div className="mt-3 flex items-center gap-2">
            <SearchInput
              value={searchInput}
              onValueChange={setSearchInput}
              onDebouncedChange={(next) => {
                router.replace(buildUrl({ search: next, page: 1 }));
              }}
              placeholder="নাম বা ফোন…"
              containerClassName="flex-1"
            />

            <MobileFilterSheet
              activeCount={activeFilterCount}
              title={`${title} ফিল্টার`}
              onReset={() => {
                router.push(
                  buildUrl({ dueOnly: false, showInactive: false, page: 1 }),
                );
              }}
            >
              <Button
                type="button"
                variant={initialFilters.dueOnly ? "destructive" : "outline"}
                className="h-11 w-full md:h-9 md:w-auto"
                onClick={() =>
                  router.push(
                    buildUrl({ dueOnly: !initialFilters.dueOnly, page: 1 }),
                  )
                }
              >
                শুধু বাকি আছে
              </Button>

              <Button
                type="button"
                variant={initialFilters.showInactive ? "secondary" : "outline"}
                className="h-11 w-full md:h-9 md:w-auto"
                onClick={() =>
                  router.push(
                    buildUrl({
                      showInactive: !initialFilters.showInactive,
                      page: 1,
                    }),
                  )
                }
              >
                নিষ্ক্রিয় দেখান
              </Button>
            </MobileFilterSheet>
          </div>
        </CardHeader>

        <CardContent>
          {items.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-12 text-center px-4">
              <p className="text-sm font-medium">
                {initialFilters.search.trim()
                  ? `কোনো ফলাফল নেই — “${initialFilters.search.trim()}”`
                  : `কোনো ${title} পাওয়া যায়নি`}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                ফিল্টার পরিবর্তন করুন অথবা নতুন {title} যোগ করুন।
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {items.map((p) => {
                  const bal = toDec(p.balance);
                  const hasDue = bal.gt(0);
                  return (
                    <div
                      key={p.id}
                      className="rounded-lg border bg-card p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`${basePath}/${p.id}`}
                            className="block break-words text-sm font-semibold leading-snug hover:underline"
                          >
                            <HighlightedText
                              text={p.name}
                              query={initialFilters.search}
                            />
                          </Link>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {p.phone ? (
                              <span className="tabular-nums">
                                <HighlightedText
                                  text={p.phone}
                                  query={initialFilters.search}
                                />
                              </span>
                            ) : (
                              "ফোন নেই"
                            )}
                            {p.address && (
                              <>
                                {" · "}
                                <HighlightedText
                                  text={p.address}
                                  query={initialFilters.search}
                                />
                              </>
                            )}
                          </p>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-10 shrink-0 -mr-1.5 -mt-1"
                                aria-label="অ্যাকশন"
                              />
                            }
                          >
                            <MoreHorizontal className="size-5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            {p.isActive && hasDue && (
                              <DropdownMenuItem
                                onClick={() => setPaymentPartyId(p.id)}
                              >
                                <Banknote className="mr-2 size-4" />
                                {isSupplier ? "পরিশোধ" : "বাকি আদায়"}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem
                              nativeButton={false}
                              render={<Link href={`${basePath}/${p.id}`} />}
                            >
                              <Eye className="mr-2 size-4" />
                              লেজার দেখুন
                            </DropdownMenuItem>
                            {canEdit && (
                              <>
                                <DropdownMenuItem
                                  onClick={() => {
                                    setEditing(p);
                                    setDialogOpen(true);
                                  }}
                                >
                                  <Pencil className="mr-2 size-4" />
                                  সম্পাদনা
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem
                                  onClick={() => handleToggleActive(p)}
                                  disabled={togglingId === p.id}
                                >
                                  <Power
                                    className={
                                      p.isActive
                                        ? "mr-2 size-4 text-destructive"
                                        : "mr-2 size-4 text-emerald-600"
                                    }
                                  />
                                  {p.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex items-center justify-between gap-2 border-t pt-2 text-xs">
                        <div className="flex items-center gap-1.5">
                          <Badge
                            variant={p.isActive ? "secondary" : "outline"}
                            className="text-[10px]"
                          >
                            {p.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                          </Badge>
                          {p.isActive && hasDue && (
                            <Button
                              type="button"
                              size="xs"
                              onClick={() => setPaymentPartyId(p.id)}
                            >
                              {isSupplier ? "পরিশোধ" : "আদায়"}
                            </Button>
                          )}
                        </div>
                        <span
                          className={
                            hasDue
                              ? "whitespace-nowrap text-sm font-bold tabular-nums text-destructive"
                              : "whitespace-nowrap text-sm font-medium tabular-nums"
                          }
                        >
                          {formatBDT(bal)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    {table.getHeaderGroups().map((hg) => (
                      <TableRow key={hg.id}>
                        {hg.headers.map((header) => (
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
                  <TableFooter>
                    <TableRow>
                      <TableCell colSpan={3} className="font-semibold">
                        {totalLabel}
                      </TableCell>
                      <TableCell
                        className={
                          totalBalDec.gt(0)
                            ? "text-right font-bold tabular-nums text-destructive"
                            : "text-right font-bold tabular-nums"
                        }
                      >
                        {formatBDT(totalBalDec)}
                      </TableCell>
                      <TableCell colSpan={2} />
                    </TableRow>
                  </TableFooter>
                </Table>
              </div>
            </>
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

      <PartyFormDialog
        partyType={partyType}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        party={editing}
        canSetOpeningBalance={canSetOpeningBalance}
      />

      <PartyPaymentDialog
        open={Boolean(paymentPartyId)}
        onOpenChange={(open) => {
          if (!open) setPaymentPartyId(null);
        }}
        partyType={partyType}
        partyId={paymentPartyId}
      />

      <ConfirmDialog
        open={Boolean(confirmDeactivate)}
        onOpenChange={(open) => {
          if (!open) setConfirmDeactivate(null);
        }}
        title={`${title} নিষ্ক্রিয় করবেন?`}
        description={`"${confirmDeactivate?.name ?? ""}" নিষ্ক্রিয় করলে নতুন লেনদেনে দেখাবে না, তবে পুরানো লেজার ও ইতিহাস অক্ষত থাকবে।`}
        confirmLabel="নিষ্ক্রিয় করুন"
        loading={Boolean(togglingId)}
        onConfirm={() => {
          if (confirmDeactivate) executeToggleActive(confirmDeactivate);
        }}
      />
    </div>
  );
}
