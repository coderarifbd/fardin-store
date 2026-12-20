"use client";

import { PrintDocument } from "@/components/print/print-document";
import type { MemoPrintMode } from "@/components/print/sale-memo";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type { PaymentReceiptData } from "@/lib/services/payments";
import type { ShopInfo } from "@/lib/services/setting";

interface PaymentReceiptProps {
  receipt: PaymentReceiptData;
  shop: ShopInfo;
  mode: MemoPrintMode;
  printOnly?: boolean;
}

export function PaymentReceipt({
  receipt,
  shop,
  mode,
  printOnly = false,
}: PaymentReceiptProps) {
  const isCustomer = receipt.partyType === "CUSTOMER";
  const titleBn = isCustomer ? "টাকা আদায়ের রসিদ" : "টাকা পরিশোধের রসিদ";
  const titleEn = isCustomer ? "Money Receipt" : "Payment Voucher";
  const partyLabel = isCustomer ? "কাস্টমার" : "সাপ্লায়ার";
  const amountLabel = isCustomer ? "আদায়কৃত টাকা" : "পরিশোধিত টাকা";
  const actorLabel = isCustomer ? "গ্রহণকারী" : "প্রদানকারী";
  const shortRef = receipt.id.slice(-8).toUpperCase();

  if (mode === "thermal") {
    return (
      <PrintDocument size="80mm" printOnly={printOnly}>
        <div className="text-[11px] leading-snug text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            <h2 className="text-base font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-[10px]">{shop.address}</p>}
            {shop.phone && (
              <p className="text-[10px]">ফোন: {toBanglaDigits(shop.phone)}</p>
            )}
            <p className="mt-1 text-xs font-bold">{titleBn}</p>
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black py-1.5 text-[10px]">
            <div className="flex justify-between gap-2">
              <span>রসিদ নং:</span>
              <span className="tabular-nums font-semibold">{shortRef}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>তারিখ:</span>
              <span>{formatDateBn(receipt.date)}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>{partyLabel}:</span>
              <span className="truncate font-medium">{receipt.partyName}</span>
            </div>
            {receipt.partyPhone && (
              <div className="flex justify-between gap-2">
                <span>ফোন:</span>
                <span>{toBanglaDigits(receipt.partyPhone)}</span>
              </div>
            )}
            <div className="flex justify-between gap-2">
              <span>অ্যাকাউন্ট:</span>
              <span>{receipt.accountName}</span>
            </div>
          </div>

          <div className="space-y-1 border-b border-dashed border-black py-2 text-[11px]">
            <div className="flex justify-between">
              <span>পূর্বের বাকি:</span>
              <span>{formatBDTBn(receipt.previousDue)}</span>
            </div>
            <div className="flex justify-between text-xs font-bold">
              <span>{amountLabel}:</span>
              <span>{formatBDTBn(receipt.amount)}</span>
            </div>
            <div className="flex justify-between font-semibold">
              <span>অবশিষ্ট বাকি:</span>
              <span>{formatBDTBn(receipt.remainingDue)}</span>
            </div>
          </div>

          {receipt.allocations.length > 0 && (
            <div className="border-b border-dashed border-black py-1.5 text-[10px]">
              <p className="font-semibold">সমন্বয়কৃত মেমো:</p>
              {receipt.allocations.map((a) => (
                <div key={a.invoiceId} className="flex justify-between">
                  <span className="tabular-nums">{a.invoiceNo}</span>
                  <span>{formatBDTBn(a.amount)}</span>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-0.5 pt-1.5 text-[10px]">
            {receipt.note && <p>নোট: {receipt.note}</p>}
            <p>
              {actorLabel}: {receipt.createdByName}
            </p>
          </div>

          <div className="mt-3 border-t border-dashed border-black pt-2 text-center text-[10px]">
            {shop.memoFooter && <p className="mb-1">{shop.memoFooter}</p>}
            <p className="font-semibold">ধন্যবাদ</p>
          </div>
        </div>
      </PrintDocument>
    );
  }

  return (
    <PrintDocument size="a4" printOnly={printOnly}>
      <div className="text-sm text-black">
        <div className="border-b-2 border-black pb-3 text-center">
          <h2 className="text-2xl font-bold">{shop.shopName}</h2>
          {shop.address && <p className="text-sm">{shop.address}</p>}
          {shop.phone && (
            <p className="text-sm">ফোন: {toBanglaDigits(shop.phone)}</p>
          )}
          <p className="mt-2 text-base font-semibold underline underline-offset-4">
            {titleBn} ({titleEn})
          </p>
        </div>

        <div className="my-4 flex flex-col justify-between gap-2 sm:flex-row">
          <div className="space-y-0.5">
            <p className="font-semibold">
              {partyLabel}: {receipt.partyName}
            </p>
            {receipt.partyPhone && (
              <p>ফোন: {toBanglaDigits(receipt.partyPhone)}</p>
            )}
            {receipt.partyAddress && <p>ঠিকানা: {receipt.partyAddress}</p>}
          </div>
          <div className="space-y-0.5 sm:text-right">
            <p className="tabular-nums font-semibold">রসিদ নং: {shortRef}</p>
            <p>তারিখ: {formatDateBn(receipt.date)}</p>
            <p>অ্যাকাউন্ট: {receipt.accountName}</p>
            <p>
              {actorLabel}: {receipt.createdByName}
            </p>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-sm">
          <tbody>
            <tr>
              <td className="border border-black px-3 py-2 font-medium">
                পূর্বের বাকি
              </td>
              <td className="border border-black px-3 py-2 text-right tabular-nums">
                {formatBDTBn(receipt.previousDue)}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-3 py-2 font-bold">
                {amountLabel}
              </td>
              <td className="border border-black px-3 py-2 text-right tabular-nums text-base font-bold">
                {formatBDTBn(receipt.amount)}
              </td>
            </tr>
            <tr>
              <td className="border border-black px-3 py-2 font-semibold">
                অবশিষ্ট বাকি
              </td>
              <td className="border border-black px-3 py-2 text-right tabular-nums font-semibold">
                {formatBDTBn(receipt.remainingDue)}
              </td>
            </tr>
          </tbody>
        </table>

        {receipt.allocations.length > 0 && (
          <div className="mt-4">
            <p className="mb-1 text-xs font-semibold">সমন্বয়কৃত মেমোসমূহ:</p>
            <table className="w-full border-collapse border border-black text-xs">
              <thead>
                <tr className="border-b border-black">
                  <th className="border border-black px-2 py-1 text-left">
                    মেমো / ইনভয়েস নং
                  </th>
                  <th className="border border-black px-2 py-1 text-right">
                    সমন্বয়কৃত টাকা
                  </th>
                </tr>
              </thead>
              <tbody>
                {receipt.allocations.map((a) => (
                  <tr key={a.invoiceId}>
                    <td className="border border-black px-2 py-1 tabular-nums">
                      {a.invoiceNo}
                    </td>
                    <td className="border border-black px-2 py-1 text-right tabular-nums">
                      {formatBDTBn(a.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {receipt.note && (
          <p className="mt-4 text-xs">
            <span className="font-semibold">নোট: </span>
            {receipt.note}
          </p>
        )}

        <div className="mt-14 grid grid-cols-2 gap-12 text-center text-xs">
          <div className="border-t border-black pt-1">
            {partyLabel}ের স্বাক্ষর
          </div>
          <div className="border-t border-black pt-1">কর্তৃপক্ষের স্বাক্ষর</div>
        </div>

        <div className="mt-6 border-t border-black pt-2 text-center text-xs">
          {shop.memoFooter && <p>{shop.memoFooter}</p>}
          <p className="mt-1 font-semibold">ধন্যবাদ</p>
        </div>
      </div>
    </PrintDocument>
  );
}
