"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, Calendar, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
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
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, toDec } from "@/lib/money";
import type { PartyDetailData } from "@/lib/services/party";
import type { ShopInfo } from "@/lib/services/setting";

interface PartyStatementProps {
  partyType: "SUPPLIER" | "CUSTOMER";
  party: PartyDetailData;
  shop: ShopInfo;
  fromYmd: string;
  toYmd: string;
}

export function PartyStatement({
  partyType,
  party,
  shop,
  fromYmd,
  toYmd,
}: PartyStatementProps) {
  const router = useRouter();
  const [from, setFrom] = useState(fromYmd);
  const [to, setTo] = useState(toYmd);

  const isSupplier = partyType === "SUPPLIER";
  const basePath = isSupplier ? "/suppliers" : "/customers";
  const partyLabel = isSupplier ? "সাপ্লায়ার" : "কাস্টমার";
  const invoiceLabel = isSupplier ? "মোট ক্রয়" : "মোট বিক্রয়";
  const paidLabel = isSupplier ? "মোট পরিশোধ" : "মোট আদায়";
  const paymentBtnLabel = isSupplier ? "পরিশোধ" : "বাকি আদায়";
  const debitColLabel = isSupplier ? "ডেবিট (ক্রয়)" : "ডেবিট (বিক্রয়)";
  const creditColLabel = isSupplier ? "ক্রেডিট (পরিশোধ)" : "ক্রেডিট (আদায়)";

  const currentBalance = toDec(party.balance);
  const closingBalance = toDec(party.ledger.closingBalance);

  const handleDateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (from) qs.set("from", from);
    if (to) qs.set("to", to);
    router.push(`${basePath}/${party.id}?${qs.toString()}`);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 print:space-y-4">
      {/* A4 Print Header (visible only when printing) */}
      <div className="hidden border-b pb-4 print:block">
        <div className="text-center">
          <h1 className="text-2xl font-bold">{shop.shopName}</h1>
          {shop.address && <p className="text-sm">{shop.address}</p>}
          {shop.phone && <p className="text-sm">ফোন: {shop.phone}</p>}
          <p className="mt-2 text-base font-semibold underline underline-offset-4">
            {partyLabel} হিসাব বিবরণী (Statement)
          </p>
        </div>

        <div className="mt-4 flex items-start justify-between text-sm">
          <div>
            <p className="font-semibold">
              {partyLabel}: {party.name}
            </p>
            {party.phone && <p>ফোন: {party.phone}</p>}
            {party.address && <p>ঠিকানা: {party.address}</p>}
          </div>
          <div className="text-right">
            <p>
              সময়কাল: {formatDateBn(fromYmd)} – {formatDateBn(toYmd)}
            </p>
            <p className="font-semibold">
              বর্তমান বাকি: {formatBDT(currentBalance)}
            </p>
          </div>
        </div>
      </div>

      {/* Screen Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between print:hidden">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={basePath}
            aria-label="তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {party.name}
              </h1>
              <Badge variant={party.isActive ? "secondary" : "outline"}>
                {party.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {party.phone ? `ফোন: ${party.phone}` : "ফোন নম্বর নেই"}
              {party.address ? ` • ${party.address}` : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className="group relative inline-flex"
            title="ফেজ ৯-এ চালু হবে"
          >
            <Button
              type="button"
              variant="secondary"
              disabled
              className="pointer-events-none"
            >
              <Banknote className="mr-1.5 size-4" />
              {paymentBtnLabel}
            </Button>
            <span className="pointer-events-none absolute -top-9 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap rounded-md bg-foreground px-2 py-1 text-xs text-background opacity-0 shadow transition-opacity group-hover:opacity-100">
              ফেজ ৯-এ চালু হবে
            </span>
          </span>

          <Button type="button" variant="outline" onClick={handlePrint}>
            <Printer className="mr-1.5 size-4" />
            প্রিন্ট (A4)
          </Button>
        </div>
      </div>

      {/* Summary Cards (screen) */}
      <div className="grid gap-4 sm:grid-cols-3 print:hidden">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{invoiceLabel}</CardDescription>
            <CardTitle className="text-xl">
              {formatBDT(party.totalInvoiceAmount)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>{paidLabel}</CardDescription>
            <CardTitle className="text-xl">
              {formatBDT(party.totalPaidAmount)}
            </CardTitle>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>বর্তমান বাকি</CardDescription>
            <CardTitle
              className={
                currentBalance.gt(0)
                  ? "text-xl text-destructive"
                  : "text-xl"
              }
            >
              {formatBDT(currentBalance)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {/* Ledger Card */}
      <Card className="print:border-0 print:shadow-none">
        <CardHeader className="pb-3 print:hidden">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold">
                লেজার বিবরণী
              </CardTitle>
              <CardDescription>
                {formatDateBn(fromYmd)} থেকে {formatDateBn(toYmd)}
              </CardDescription>
            </div>

            <form
              onSubmit={handleDateSubmit}
              className="flex flex-wrap items-center gap-2"
            >
              <div className="flex items-center gap-1.5">
                <Calendar className="size-4 text-muted-foreground" />
                <Input
                  type="date"
                  value={from}
                  onChange={(e) => setFrom(e.target.value)}
                  className="w-36"
                  aria-label="শুরুর তারিখ"
                />
                <span className="text-xs text-muted-foreground">থেকে</span>
                <Input
                  type="date"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  className="w-36"
                  aria-label="শেষ তারিখ"
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">
                দেখুন
              </Button>
            </form>
          </div>
        </CardHeader>

        <CardContent className="print:p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>তারিখ</TableHead>
                  <TableHead>বিবরণ</TableHead>
                  <TableHead className="text-right">{debitColLabel}</TableHead>
                  <TableHead className="text-right">{creditColLabel}</TableHead>
                  <TableHead className="text-right">চলমান ব্যালেন্স</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {party.ledger.rows.map((row) => {
                  const debitDec = toDec(row.debit);
                  const creditDec = toDec(row.credit);
                  const runDec = toDec(row.runningBalance);
                  return (
                    <TableRow
                      key={row.id}
                      className={row.isOpening ? "bg-muted/40 font-medium" : ""}
                    >
                      <TableCell className="whitespace-nowrap text-xs sm:text-sm">
                        {formatDateBn(row.date)}
                      </TableCell>
                      <TableCell className="text-sm">{row.description}</TableCell>
                      <TableCell className="text-right font-mono text-xs sm:text-sm">
                        {row.isOpening || debitDec.isZero()
                          ? "—"
                          : formatBDT(debitDec)}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs sm:text-sm">
                        {row.isOpening || creditDec.isZero()
                          ? "—"
                          : formatBDT(creditDec)}
                      </TableCell>
                      <TableCell
                        className={
                          runDec.gt(0)
                            ? "text-right font-mono text-xs font-semibold text-destructive sm:text-sm print:text-black"
                            : "text-right font-mono text-xs font-medium sm:text-sm"
                        }
                      >
                        {formatBDT(runDec)}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
              <TableFooter>
                <TableRow>
                  <TableCell colSpan={2} className="font-semibold">
                    সময়কালের মোট / সমাপনী ব্যালেন্স
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold">
                    {formatBDT(party.ledger.totalDebit)}
                  </TableCell>
                  <TableCell className="text-right font-mono font-semibold">
                    {formatBDT(party.ledger.totalCredit)}
                  </TableCell>
                  <TableCell
                    className={
                      closingBalance.gt(0)
                        ? "text-right font-mono font-bold text-destructive print:text-black"
                        : "text-right font-mono font-bold"
                    }
                  >
                    {formatBDT(closingBalance)}
                  </TableCell>
                </TableRow>
              </TableFooter>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* Print Footer */}
      {shop.memoFooter && (
        <p className="hidden border-t pt-3 text-center text-xs text-muted-foreground print:block">
          {shop.memoFooter}
        </p>
      )}
    </div>
  );
}
