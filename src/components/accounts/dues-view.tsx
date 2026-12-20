"use client";

import { useState } from "react";
import Link from "next/link";
import { Banknote, CheckCircle2, Search } from "lucide-react";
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
import { Input } from "@/components/ui/input";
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
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.name.toLowerCase().includes(q) ||
        (r.phone && r.phone.toLowerCase().includes(q)),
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
        <div className="flex flex-col items-center justify-center py-12 text-center text-muted-foreground">
          <CheckCircle2 className="mb-2 size-10 text-emerald-600 opacity-60" />
          <p className="text-sm font-medium">
            {isCustomer
              ? "কোনো কাস্টমারের কাছে বাকি নেই"
              : "কোনো সাপ্লায়ারের কাছে দেনা নেই"}
          </p>
        </div>
      );
    }

    return (
      <div className="overflow-x-auto">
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
                    {row.name}
                  </Link>
                </TableCell>
                <TableCell className="tabular-nums text-xs sm:text-sm">
                  {row.phone ?? "—"}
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

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম বা ফোন দিয়ে খুঁজুন..."
            className="pl-8"
          />
        </div>
      </div>

      {/* Top Totals */}
      <div className="grid gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              কাস্টমারের কাছে মোট পাওনা (
              {toBanglaDigits(String(data.customers.length))} জন)
            </CardDescription>
            <CardTitle className="tabular-nums text-2xl text-emerald-700 dark:text-emerald-400">
              {formatBDT(data.totalReceivable)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>
              সাপ্লায়ারকে মোট দেনা (
              {toBanglaDigits(String(data.suppliers.length))} জন)
            </CardDescription>
            <CardTitle className="tabular-nums text-2xl text-destructive">
              {formatBDT(data.totalPayable)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>নিট পাওনা − দেনা</CardDescription>
            <CardTitle className="tabular-nums text-2xl">
              {formatBDT(data.netPosition)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="customers" className="space-y-4">
        <TabsList>
          <TabsTrigger value="customers">
            কাস্টমারের কাছে পাওনা ({toBanglaDigits(String(data.customers.length))})
          </TabsTrigger>
          <TabsTrigger value="suppliers">
            সাপ্লায়ারকে দেনা ({toBanglaDigits(String(data.suppliers.length))})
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
