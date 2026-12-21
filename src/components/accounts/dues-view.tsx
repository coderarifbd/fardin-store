"use client";

import { useState } from "react";
import Link from "next/link";
import { Banknote, CheckCircle2 } from "lucide-react";
import { PartyPaymentDialog } from "@/components/forms/party-payment-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { SearchInput } from "@/components/ui/search-input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { PartyType } from "@/generated/prisma/client";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toBanglaDigits } from "@/lib/money";
import { rankEntityMatches } from "@/lib/search-utils";
import type {
  AgeBucketKey,
  DuePartyRow,
  DuesOverviewData,
} from "@/lib/services/payments";

function AgeBucketBadge({
  bucket,
  label,
}: {
  bucket: AgeBucketKey;
  label: string;
}) {
  if (bucket === "90_PLUS") {
    return <Badge variant="destructive">{label}</Badge>;
  }
  if (bucket === "61_90") {
    return (
      <Badge
        variant="outline"
        className="border-destructive text-destructive"
      >
        {label}
      </Badge>
    );
  }
  if (bucket === "31_60") {
    return (
      <Badge
        variant="outline"
        className="border-amber-500 text-amber-700 dark:text-amber-400"
      >
        {label}
      </Badge>
    );
  }
  return <Badge variant="secondary">{label}</Badge>;
}

interface DuesViewProps {
  data: DuesOverviewData;
}

export function DuesView({ data }: DuesViewProps) {
  const [search, setSearch] = useState("");
  const [paymentTarget, setPaymentTarget] = useState<{
    partyType: PartyType;
    partyId: string;
  } | null>(null);

  const filterRows = (rows: DuePartyRow[]) => {
    const q = search.trim();
    if (!q) return rows;
    return rankEntityMatches(
      rows,
      (r) => ({
        primary: r.name,
        code: r.phone,
      }),
      q,
    );
  };

  const filteredCustomers = filterRows(data.customers);
  const filteredSuppliers = filterRows(data.suppliers);

  const renderTable = (partyType: PartyType, rows: DuePartyRow[]) => {
    const isCustomer = partyType === "CUSTOMER";
    const basePath = isCustomer ? "/customers" : "/suppliers";
    const btnLabel = isCustomer ? "আদায়" : "পরিশোধ";

    if (rows.length === 0) {
      return (
        <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground px-4">
          <CheckCircle2 className="mb-2 size-10 text-emerald-600 opacity-60" />
          <p className="text-sm font-medium">
            {search.trim()
              ? `কোনো ফলাফল নেই — “${search.trim()}”`
              : isCustomer
                ? "কোনো কাস্টমারের কাছে বাকি নেই"
                : "কোনো সাপ্লায়ারের কাছে দেনা নেই"}
          </p>
        </div>
      );
    }

    return (
      <>
        {/* Mobile Stacked Cards (< md) */}
        <div className="space-y-2.5 md:hidden">
          {rows.map((row) => (
            <div
              key={row.id}
              className="rounded-lg border bg-card p-3.5 space-y-2"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`${basePath}/${row.id}`}
                    className="block break-words text-sm font-semibold hover:underline"
                  >
                    <HighlightedText text={row.name} query={search} />
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {row.phone ? (
                      <span className="tabular-nums">
                        <HighlightedText text={row.phone} query={search} />
                      </span>
                    ) : (
                      "ফোন নেই"
                    )}
                    {" · "}
                    {formatDateBn(row.oldestDueDate)}
                  </p>
                </div>
                <span className="whitespace-nowrap text-sm font-bold tabular-nums text-destructive">
                  {formatBDT(row.balance)}
                </span>
              </div>

              <div className="flex items-center justify-between gap-2 border-t pt-2">
                <AgeBucketBadge
                  bucket={row.ageBucket}
                  label={row.ageBucketLabelBn}
                />
                <Button
                  type="button"
                  size="sm"
                  className="h-9"
                  onClick={() =>
                    setPaymentTarget({ partyType, partyId: row.id })
                  }
                >
                  <Banknote className="mr-1.5 size-3.5" />
                  {btnLabel}
                </Button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table (md+) */}
        <div className="hidden overflow-x-auto md:block">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>নাম</TableHead>
                <TableHead>ফোন</TableHead>
                <TableHead className="text-right">মোট বাকি</TableHead>
                <TableHead>সবচেয়ে পুরাতন বাকির তারিখ</TableHead>
                <TableHead>বয়স</TableHead>
                <TableHead className="text-right">অ্যাকশন</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableCell>
                    <Link
                      href={`${basePath}/${row.id}`}
                      className="font-medium hover:underline"
                    >
                      <HighlightedText text={row.name} query={search} />
                    </Link>
                  </TableCell>
                  <TableCell className="tabular-nums text-xs sm:text-sm">
                    {row.phone ? (
                      <HighlightedText text={row.phone} query={search} />
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-right tabular-nums font-semibold text-destructive whitespace-nowrap">
                    {formatBDT(row.balance)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                    {formatDateBn(row.oldestDueDate)}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    <AgeBucketBadge
                      bucket={row.ageBucket}
                      label={row.ageBucketLabelBn}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      type="button"
                      size="sm"
                      onClick={() =>
                        setPaymentTarget({ partyType, partyId: row.id })
                      }
                    >
                      <Banknote className="mr-1.5 size-3.5" />
                      {btnLabel}
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </>
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">বাকি হিসাব</h1>
          <p className="text-sm text-muted-foreground">
            কাস্টমারের কাছে পাওনা ও সাপ্লায়ারকে দেনার তালিকা
          </p>
        </div>

        <SearchInput
          value={search}
          onValueChange={setSearch}
          placeholder="নাম বা ফোন…"
          containerClassName="w-full sm:w-72"
        />
      </div>

      {/* Top Totals */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              মোট পাওনা ({toBanglaDigits(String(data.customers.length))})
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold text-emerald-700 sm:text-2xl dark:text-emerald-400">
              {formatBDT(data.totalReceivable)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              মোট দেনা ({toBanglaDigits(String(data.suppliers.length))})
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold text-destructive sm:text-2xl">
              {formatBDT(data.totalPayable)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card className="col-span-2 sm:col-span-1">
          <CardHeader className="p-3.5 pb-3 sm:p-6 sm:pb-4">
            <CardDescription className="text-xs sm:text-sm">
              নিট পাওনা − দেনা
            </CardDescription>
            <CardTitle className="whitespace-nowrap tabular-nums text-lg font-bold sm:text-2xl">
              {formatBDT(data.netPosition)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="customers" className="space-y-4">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="customers" className="flex-1 sm:flex-none">
            কাস্টমার ({toBanglaDigits(String(data.customers.length))})
          </TabsTrigger>
          <TabsTrigger value="suppliers" className="flex-1 sm:flex-none">
            সাপ্লায়ার ({toBanglaDigits(String(data.suppliers.length))})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="customers">
          <Card>
            <CardContent className="pt-4">
              {renderTable("CUSTOMER", filteredCustomers)}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="suppliers">
          <Card>
            <CardContent className="pt-4">
              {renderTable("SUPPLIER", filteredSuppliers)}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <PartyPaymentDialog
        open={Boolean(paymentTarget)}
        onOpenChange={(open) => {
          if (!open) setPaymentTarget(null);
        }}
        partyType={paymentTarget?.partyType ?? "CUSTOMER"}
        partyId={paymentTarget?.partyId ?? null}
      />
    </div>
  );
}
