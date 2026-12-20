"use client";

import { PrintDocument } from "@/components/print/print-document";
import { formatDateBn } from "@/lib/dates";
import {
  formatBDT,
  formatBDTBn,
  toBanglaDigits,
  toDec,
  type DecimalInput,
} from "@/lib/money";
import type { ShopInfo } from "@/lib/services/setting";

export type MemoPrintMode = "thermal" | "a4";

export interface SaleMemoPayload {
  invoiceNo: string;
  date: string;
  customerName: string;
  customerPhone: string | null;
  customerAddress: string | null;
  cashierName: string;
  subtotal: string;
  discount: string;
  total: string;
  paid: string;
  due: string;
  change?: string;
  isRevised?: boolean;
  payments: Array<{ accountName: string; amount: string }>;
  items: Array<{
    productName: string;
    productNameBn: string | null;
    unitNameBn: string;
    qty: string;
    unitPrice: string;
    discount: string;
    lineTotal: string;
  }>;
}

interface SaleMemoProps {
  sale: SaleMemoPayload;
  shop: ShopInfo;
  mode: MemoPrintMode;
  printOnly?: boolean;
}

export function SaleMemo({
  sale,
  shop,
  mode,
  printOnly = false,
}: SaleMemoProps) {
  const discountDec = toDec(sale.discount);
  const dueDec = toDec(sale.due);
  const changeDec = toDec(sale.change ?? "0");
  const useBn = shop.showBanglaDigitsOnMemo !== false;

  const fmtDigits = (v: string) => (useBn ? toBanglaDigits(v) : v);
  const fmtMoney = (v: DecimalInput) => (useBn ? formatBDTBn(v) : formatBDT(v));

  if (mode === "thermal") {
    return (
      <PrintDocument size="80mm" printOnly={printOnly}>
        <div className="font-sans text-[11px] leading-snug text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            {shop.logoUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={shop.logoUrl}
                alt={shop.shopName}
                className="mx-auto mb-1 max-h-10 max-w-[140px] object-contain"
              />
            )}
            <h2 className="text-base font-bold">{shop.shopName}</h2>
            {shop.address && <p className="text-[10px]">{shop.address}</p>}
            {shop.phone && (
              <p className="text-[10px]">ফোন: {fmtDigits(shop.phone)}</p>
            )}
          </div>

          <div className="space-y-0.5 border-b border-dashed border-black py-1.5 text-[10px]">
            <div className="flex justify-between">
              <span>মেমো নং:</span>
              <span className="tabular-nums font-semibold">
                {sale.invoiceNo}
                {sale.isRevised && (
                  <span className="ml-1 rounded border border-black px-1 text-[9px] font-medium">
                    সংশোধিত
                  </span>
                )}
              </span>
            </div>
            <div className="flex justify-between">
              <span>তারিখ:</span>
              <span>{formatDateBn(sale.date, { withTime: true })}</span>
            </div>
            <div className="flex justify-between">
              <span>ক্রেতা:</span>
              <span className="font-medium">{sale.customerName}</span>
            </div>
            {sale.customerPhone && (
              <div className="flex justify-between">
                <span>ফোন:</span>
                <span>{fmtDigits(sale.customerPhone)}</span>
              </div>
            )}
          </div>

          <table className="w-full border-collapse py-1 text-[10px]">
            <thead>
              <tr className="border-b border-dashed border-black text-left">
                <th className="py-1 font-semibold">পণ্য</th>
                <th className="py-1 text-right font-semibold">পরিমাণ</th>
                <th className="py-1 text-right font-semibold">দর</th>
                <th className="py-1 text-right font-semibold">মোট</th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((item, idx) => (
                <tr key={idx} className="border-b border-dotted border-black/40">
                  <td className="py-1 pr-1 align-top">
                    {item.productNameBn || item.productName}
                  </td>
                  <td className="py-1 text-right align-top whitespace-nowrap">
                    {fmtDigits(item.qty)} {item.unitNameBn}
                  </td>
                  <td className="py-1 text-right align-top whitespace-nowrap">
                    {fmtDigits(item.unitPrice)}
                  </td>
                  <td className="py-1 text-right align-top font-medium whitespace-nowrap">
                    {fmtDigits(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="space-y-0.5 border-t border-dashed border-black pt-1.5 text-[11px]">
            <div className="flex justify-between">
              <span>সাবটোটাল:</span>
              <span>{fmtMoney(sale.subtotal)}</span>
            </div>
            {discountDec.gt(0) && (
              <div className="flex justify-between">
                <span>ছাড়:</span>
                <span>-{fmtMoney(discountDec)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-black pt-1 text-xs font-bold">
              <span>সর্বমোট:</span>
              <span>{fmtMoney(sale.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>পরিশোধ:</span>
              <span>{fmtMoney(sale.paid)}</span>
            </div>
            {sale.payments.length > 1 && (
              <div className="space-y-0.5 pl-2 text-[10px]">
                {sale.payments.map((p, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>• {p.accountName}:</span>
                    <span>{fmtMoney(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            {dueDec.gt(0) && (
              <div className="flex justify-between font-bold">
                <span>বাকি:</span>
                <span>{fmtMoney(dueDec)}</span>
              </div>
            )}
            {changeDec.gt(0) && (
              <div className="flex justify-between">
                <span>ফেরত:</span>
                <span>{fmtMoney(changeDec)}</span>
              </div>
            )}
          </div>

          <div className="mt-3 space-y-1 border-t border-dashed border-black pt-2 text-center text-[10px]">
            {shop.memoFooter && <p>{shop.memoFooter}</p>}
            <p className="text-xs font-bold">ধন্যবাদ</p>
          </div>
        </div>
      </PrintDocument>
    );
  }

  // A4 Memo
  return (
    <PrintDocument size="a4" printOnly={printOnly}>
      <div className="text-sm text-black">
        <div className="border-b-2 border-black pb-3 text-center">
          {shop.logoUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={shop.logoUrl}
              alt={shop.shopName}
              className="mx-auto mb-2 max-h-14 max-w-[200px] object-contain"
            />
          )}
          <h2 className="text-2xl font-bold">{shop.shopName}</h2>
          {shop.address && <p className="text-sm">{shop.address}</p>}
          {shop.phone && (
            <p className="text-sm">ফোন: {fmtDigits(shop.phone)}</p>
          )}
          <p className="mt-2 text-base font-semibold underline underline-offset-4">
            বিক্রয় মেমো (Sales Invoice)
          </p>
        </div>

        <div className="my-4 flex flex-col justify-between gap-2 text-sm sm:flex-row sm:items-start">
          <div className="space-y-0.5">
            <p className="font-semibold">ক্রেতা: {sale.customerName}</p>
            {sale.customerPhone && (
              <p>ফোন: {fmtDigits(sale.customerPhone)}</p>
            )}
            {sale.customerAddress && <p>ঠিকানা: {sale.customerAddress}</p>}
          </div>
          <div className="space-y-0.5 sm:text-right">
            <p className="tabular-nums font-semibold">
              মেমো নং: {sale.invoiceNo}
              {sale.isRevised && (
                <span className="ml-2 rounded border border-black px-1.5 py-0.5 text-[11px] font-medium">
                  সংশোধিত
                </span>
              )}
            </p>
            <p>তারিখ: {formatDateBn(sale.date, { withTime: true })}</p>
            <p>বিক্রয়কর্মী: {sale.cashierName}</p>
          </div>
        </div>

        <div className="overflow-x-auto">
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
                  পরিমাণ
                </th>
                <th className="border border-black px-2 py-1.5 text-right font-semibold">
                  দর
                </th>
                <th className="border border-black px-2 py-1.5 text-right font-semibold">
                  ছাড়
                </th>
                <th className="border border-black px-2 py-1.5 text-right font-semibold">
                  মোট
                </th>
              </tr>
            </thead>
            <tbody>
              {sale.items.map((item, idx) => (
                <tr key={idx}>
                  <td className="border border-black px-2 py-1.5">
                    {fmtDigits(String(idx + 1))}
                  </td>
                  <td className="border border-black px-2 py-1.5">
                    {item.productNameBn || item.productName}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {fmtDigits(item.qty)} {item.unitNameBn}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {fmtMoney(item.unitPrice)}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                    {toDec(item.discount).gt(0)
                      ? fmtMoney(item.discount)
                      : "—"}
                  </td>
                  <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                    {fmtMoney(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-col items-start justify-between gap-4 sm:flex-row">
          <div className="max-w-xs space-y-1 text-xs">
            {sale.payments.length > 0 && (
              <div>
                <p className="font-semibold">পেমেন্ট বিবরণ:</p>
                {sale.payments.map((p, idx) => (
                  <p key={idx}>
                    {p.accountName}: {fmtMoney(p.amount)}
                  </p>
                ))}
              </div>
            )}
            {shop.memoFooter && <p className="pt-2">{shop.memoFooter}</p>}
          </div>

          <div className="w-full space-y-1 text-sm sm:w-64">
            <div className="flex justify-between">
              <span>সাবটোটাল:</span>
              <span>{fmtMoney(sale.subtotal)}</span>
            </div>
            {discountDec.gt(0) && (
              <div className="flex justify-between">
                <span>মোট ছাড়:</span>
                <span>-{fmtMoney(discountDec)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-black pt-1 text-base font-bold">
              <span>সর্বমোট:</span>
              <span>{fmtMoney(sale.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>পরিশোধ:</span>
              <span>{fmtMoney(sale.paid)}</span>
            </div>
            {dueDec.gt(0) && (
              <div className="flex justify-between font-bold">
                <span>বাকি:</span>
                <span>{fmtMoney(dueDec)}</span>
              </div>
            )}
            {changeDec.gt(0) && (
              <div className="flex justify-between">
                <span>ফেরত:</span>
                <span>{fmtMoney(changeDec)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Signature lines */}
        <div className="mt-16 flex items-end justify-between text-xs">
          <div className="w-44 border-t border-black pt-1 text-center">
            ক্রেতার স্বাক্ষর
          </div>
          <div className="w-44 border-t border-black pt-1 text-center">
            বিক্রেতার স্বাক্ষর ({sale.cashierName})
          </div>
        </div>
      </div>
    </PrintDocument>
  );
}
