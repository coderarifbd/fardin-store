"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Banknote, Calendar, Printer } from "lucide-react";
import { PrintDocument } from "@/components/print/print-document";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LinkButton } from "@/components/ui/link-button";
import { formatDateBn } from "@/lib/dates";
import { formatBDT, formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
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

  return (
    <div className="space-y-6 print:space-y-0">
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

          <Button
            type="button"
            variant="outline"
            onClick={() => window.print()}
          >
            <Printer className="mr-1.5 size-4" />
            প্রিন্ট (A4)
          </Button>
        </div>
      </div>

      {/* Summary Cards (screen only) */}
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

      {/* Date Range Filter (screen only) */}
      <form
        onSubmit={handleDateSubmit}
        className="mx-auto flex w-full max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden"
      >
        <p className="text-sm font-medium text-muted-foreground">
          লেজার সময়কাল: {formatDateBn(fromYmd)} – {formatDateBn(toYmd)}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="size-4 text-muted-foreground" />
          <Input
            type="date"
            value={from}
            onChange={(e) => setFrom(e.target.value)}
            className="w-36 bg-background"
            aria-label="শুরুর তারিখ"
          />
          <span className="text-xs text-muted-foreground">থেকে</span>
          <Input
            type="date"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className="w-36 bg-background"
            aria-label="শেষ তারিখ"
          />
          <Button type="submit" size="sm" variant="secondary">
            দেখুন
          </Button>
        </div>
      </form>

      {/* White Paper A4 Statement */}
      <PrintDocument size="a4">
        <div className="text-sm text-black">
          <div className="border-b-2 border-black pb-3 text-center">
            <h2 className="text-2xl font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-sm">{shop.address}</p>}
            {shop.phone && (
              <p className="text-sm">ফোন: {toBanglaDigits(shop.phone)}</p>
            )}
            <p className="mt-2 text-base font-semibold underline underline-offset-4">
              {partyLabel} হিসাব বিবরণী (Statement)
            </p>
          </div>

          <div className="my-4 flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-start">
            <div className="space-y-0.5">
              <p className="font-semibold">
                {partyLabel}: {party.name}
              </p>
              {party.phone && (
                <p>ফোন: {toBanglaDigits(party.phone)}</p>
              )}
              {party.address && <p>ঠিকানা: {party.address}</p>}
            </div>
            <div className="space-y-0.5 sm:text-right">
              <p>
                সময়কাল: {formatDateBn(fromYmd)} – {formatDateBn(toYmd)}
              </p>
              <p className="font-semibold">
                বর্তমান বাকি: {formatBDTBn(currentBalance)}
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse border border-black text-sm">
              <thead>
                <tr className="border-b-2 border-black">
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    তারিখ
                  </th>
                  <th className="border border-black px-2 py-1.5 text-left font-semibold">
                    বিবরণ
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    {debitColLabel}
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    {creditColLabel}
                  </th>
                  <th className="border border-black px-2 py-1.5 text-right font-semibold">
                    চলমান ব্যালেন্স
                  </th>
                </tr>
              </thead>
              <tbody>
                {party.ledger.rows.map((row) => {
                  const debitDec = toDec(row.debit);
                  const creditDec = toDec(row.credit);
                  const runDec = toDec(row.runningBalance);
                  return (
                    <tr
                      key={row.id}
                      className={row.isOpening ? "font-semibold" : ""}
                    >
                      <td className="border border-black px-2 py-1.5 whitespace-nowrap">
                        {formatDateBn(row.date)}
                      </td>
                      <td className="border border-black px-2 py-1.5">
                        {row.description}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                        {row.isOpening || debitDec.isZero()
                          ? "—"
                          : formatBDTBn(debitDec)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                        {row.isOpening || creditDec.isZero()
                          ? "—"
                          : formatBDTBn(creditDec)}
                      </td>
                      <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                        {formatBDTBn(runDec)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-black font-bold">
                  <td
                    colSpan={2}
                    className="border border-black px-2 py-1.5 text-left"
                  >
                    সময়কালের মোট / সমাপনী ব্যালেন্স
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(party.ledger.totalDebit)}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(party.ledger.totalCredit)}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {formatBDTBn(closingBalance)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {shop.memoFooter && (
            <p className="mt-8 border-t border-black pt-2 text-center text-xs">
              {shop.memoFooter}
            </p>
          )}
        </div>
      </PrintDocument>
    </div>
  );
}
