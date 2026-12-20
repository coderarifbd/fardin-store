"use client";

import { PrintDocument } from "@/components/print/print-document";
import type { MemoPrintMode } from "@/components/print/sale-memo";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type { SaleReturnSlipData } from "@/lib/services/returns";
import type { ShopInfo } from "@/lib/services/setting";

interface SaleReturnSlipProps {
  returnSlip: SaleReturnSlipData;
  shop: ShopInfo;
  mode: MemoPrintMode;
  printOnly?: boolean;
}

export function SaleReturnSlip({
  returnSlip,
  shop,
  mode,
  printOnly = false,
}: SaleReturnSlipProps) {
  const methodLabel =
    returnSlip.refundMethod === "REDUCE_DUE"
      ? "বাকি থেকে বাদ"
      : returnSlip.accountName
        ? `নগদ ফেরত (${returnSlip.accountName})`
        : "নগদ ফেরত";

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
            <p className="mt-1 text-xs font-bold">বিক্রয় ফেরত স্লিপ</p>
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black py-1.5 text-[10px]">
            <div className="flex justify-between gap-2">
              <span>মূল মেমো:</span>
              <span className="tabular-nums font-semibold">
                {returnSlip.saleInvoiceNo}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>তারিখ:</span>
              <span>{formatDateBn(returnSlip.date, { withTime: true })}</span>
            </div>
            <div className="flex justify-between gap-2">
              <span>ক্রেতা:</span>
              <span className="truncate font-medium">
                {returnSlip.customerName}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span>গ্রহণকারী:</span>
              <span>{returnSlip.createdByName}</span>
            </div>
          </div>

          <table className="my-1.5 w-full border-collapse text-[10px]">
            <thead>
              <tr className="border-b border-black">
                <th className="py-1 text-left font-semibold">পণ্য</th>
                <th className="py-1 text-right font-semibold">পরিমাণ</th>
                <th className="py-1 text-right font-semibold">ফেরত</th>
              </tr>
            </thead>
            <tbody>
              {returnSlip.items.map((item, idx) => (
                <tr key={idx} className="border-b border-dotted border-black/40">
                  <td className="py-1 pr-1 align-top">
                    {item.productNameBn || item.productName}
                  </td>
                  <td className="py-1 pr-1 text-right align-top whitespace-nowrap">
                    {toBanglaDigits(item.qty)} {item.unitNameBn}
                  </td>
                  <td className="py-1 text-right align-top font-medium whitespace-nowrap">
                    {formatBDTBn(item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-0.5 border-t border-black pt-1.5 text-[11px]">
            <div className="flex justify-between text-xs font-bold">
              <span>মোট ফেরত:</span>
              <span>{formatBDTBn(returnSlip.total)}</span>
            </div>
            <div className="flex justify-between text-[10px]">
              <span>ফেরতের মাধ্যম:</span>
              <span>{methodLabel}</span>
            </div>
            {returnSlip.note && (
              <p className="pt-1 text-[10px]">নোট: {returnSlip.note}</p>
            )}
          </div>

          <div className="mt-3 border-t border-dashed border-black pt-2 text-center text-[10px]">
            {shop.memoFooter && <p className="mb-1">{shop.memoFooter}</p>}
            <p className="font-semibold">ধন্যবাদ</p>
          </div>
        </div>
      </PrintDocument>
    );
  }

  // A4 Return Slip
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
            বিক্রয় ফেরত স্লিপ (Sale Return Slip)
          </p>
        </div>

        <div className="my-4 flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-start">
          <div className="space-y-0.5">
            <p className="font-semibold">ক্রেতা: {returnSlip.customerName}</p>
            {returnSlip.customerPhone && (
              <p>ফোন: {toBanglaDigits(returnSlip.customerPhone)}</p>
            )}
            {returnSlip.customerAddress && (
              <p>ঠিকানা: {returnSlip.customerAddress}</p>
            )}
          </div>
          <div className="space-y-0.5 sm:text-right">
            <p className="tabular-nums font-semibold">
              মূল মেমো নং: {returnSlip.saleInvoiceNo}
            </p>
            <p>
              তারিখ: {formatDateBn(returnSlip.date, { withTime: true })}
            </p>
            <p>ফেরতের মাধ্যম: {methodLabel}</p>
            <p>গ্রহণকারী: {returnSlip.createdByName}</p>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-sm">
          <thead>
            <tr className="border-b-2 border-black">
              <th className="border border-black px-2 py-1.5 text-left font-semibold">
                ক্রম
              </th>
              <th className="border border-black px-2 py-1.5 text-left font-semibold">
                পণ্যের বিবরণ
              </th>
              <th className="border border-black px-2 py-1.5 text-right font-semibold">
                ফেরত পরিমাণ
              </th>
              <th className="border border-black px-2 py-1.5 text-right font-semibold">
                ফেরত টাকা
              </th>
            </tr>
          </thead>
          <tbody>
            {returnSlip.items.map((item, idx) => (
              <tr key={idx}>
                <td className="border border-black px-2 py-1.5">
                  {toBanglaDigits(String(idx + 1))}
                </td>
                <td className="border border-black px-2 py-1.5 font-medium">
                  {item.productNameBn || item.productName}
                </td>
                <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                  {toBanglaDigits(item.qty)} {item.unitNameBn}
                </td>
                <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                  {formatBDTBn(item.amount)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 flex flex-col justify-between gap-4 sm:flex-row">
          <div className="text-xs">
            {returnSlip.note && (
              <p>
                <span className="font-semibold">নোট: </span>
                {returnSlip.note}
              </p>
            )}
          </div>
          <div className="w-full space-y-1 sm:w-64">
            <div className="flex justify-between border-t border-black pt-1 text-base font-bold">
              <span>সর্বমোট ফেরত:</span>
              <span>{formatBDTBn(returnSlip.total)}</span>
            </div>
            <div className="flex justify-between text-xs">
              <span>মাধ্যম:</span>
              <span>{methodLabel}</span>
            </div>
          </div>
        </div>

        <div className="mt-12 grid grid-cols-2 gap-12 text-center text-xs">
          <div className="border-t border-black pt-1">ক্রেতার স্বাক্ষর</div>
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
