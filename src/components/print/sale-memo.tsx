"use client";

import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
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
}

export function SaleMemo({ sale, shop, mode }: SaleMemoProps) {
  const discountDec = toDec(sale.discount);
  const dueDec = toDec(sale.due);
  const changeDec = toDec(sale.change ?? "0");

  if (mode === "thermal") {
    return (
      <div className="hidden print:block">
        <style>{`
          @media print {
            @page {
              size: 80mm auto;
              margin: 3mm;
            }
          }
        `}</style>

        <div className="mx-auto w-[74mm] font-sans text-[11px] leading-snug text-black">
          <div className="border-b border-dashed border-black pb-2 text-center">
            <h1 className="text-base font-bold">{shop.shopName}</h1>
            {shop.address && <p className="text-[10px]">{shop.address}</p>}
            {shop.phone && (
              <p className="text-[10px]">
                ফোন: {toBanglaDigits(shop.phone)}
              </p>
            )}
          </div>

          <div className="border-b border-dashed border-black py-1.5 text-[10px] space-y-0.5">
            <div className="flex justify-between">
              <span>মেমো নং:</span>
              <span className="font-mono font-semibold">{sale.invoiceNo}</span>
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
                <span>{toBanglaDigits(sale.customerPhone)}</span>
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
                    {toBanglaDigits(item.qty)} {item.unitNameBn}
                  </td>
                  <td className="py-1 text-right align-top whitespace-nowrap">
                    {toBanglaDigits(item.unitPrice)}
                  </td>
                  <td className="py-1 text-right align-top font-medium whitespace-nowrap">
                    {toBanglaDigits(item.lineTotal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="border-t border-dashed border-black pt-1.5 text-[11px] space-y-0.5">
            <div className="flex justify-between">
              <span>সাবটোটাল:</span>
              <span>{formatBDTBn(sale.subtotal)}</span>
            </div>
            {discountDec.gt(0) && (
              <div className="flex justify-between">
                <span>ছাড়:</span>
                <span>-{formatBDTBn(discountDec)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-black pt-1 text-xs font-bold">
              <span>সর্বমোট:</span>
              <span>{formatBDTBn(sale.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>পরিশোধ:</span>
              <span>{formatBDTBn(sale.paid)}</span>
            </div>
            {sale.payments.length > 1 && (
              <div className="pl-2 text-[10px] space-y-0.5">
                {sale.payments.map((p, idx) => (
                  <div key={idx} className="flex justify-between">
                    <span>• {p.accountName}:</span>
                    <span>{formatBDTBn(p.amount)}</span>
                  </div>
                ))}
              </div>
            )}
            {dueDec.gt(0) && (
              <div className="flex justify-between font-bold">
                <span>বাকি:</span>
                <span>{formatBDTBn(dueDec)}</span>
              </div>
            )}
            {changeDec.gt(0) && (
              <div className="flex justify-between">
                <span>ফেরত:</span>
                <span>{formatBDTBn(changeDec)}</span>
              </div>
            )}
          </div>

          <div className="mt-3 border-t border-dashed border-black pt-2 text-center text-[10px] space-y-1">
            {shop.memoFooter && <p>{shop.memoFooter}</p>}
            <p className="text-xs font-bold">ধন্যবাদ</p>
          </div>
        </div>
      </div>
    );
  }

  // A4 Memo
  return (
    <div className="hidden print:block">
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 14mm;
          }
        }
      `}</style>

      <div className="mx-auto text-sm text-black">
        <div className="border-b-2 border-black pb-3 text-center">
          <h1 className="text-2xl font-bold">{shop.shopName}</h1>
          {shop.address && <p className="text-sm">{shop.address}</p>}
          {shop.phone && (
            <p className="text-sm">ফোন: {toBanglaDigits(shop.phone)}</p>
          )}
          <p className="mt-2 text-base font-semibold underline underline-offset-4">
            বিক্রয় মেমো (Sales Invoice)
          </p>
        </div>

        <div className="my-4 flex items-start justify-between text-sm">
          <div className="space-y-0.5">
            <p className="font-semibold">ক্রেতা: {sale.customerName}</p>
            {sale.customerPhone && (
              <p>ফোন: {toBanglaDigits(sale.customerPhone)}</p>
            )}
            {sale.customerAddress && <p>ঠিকানা: {sale.customerAddress}</p>}
          </div>
          <div className="space-y-0.5 text-right">
            <p className="font-mono font-semibold">
              মেমো নং: {sale.invoiceNo}
            </p>
            <p>তারিখ: {formatDateBn(sale.date, { withTime: true })}</p>
            <p>বিক্রয়কর্মী: {sale.cashierName}</p>
          </div>
        </div>

        <table className="w-full border-collapse border border-black text-sm">
          <thead>
            <tr className="bg-zinc-100">
              <th className="border border-black px-2 py-1.5 text-left">ক্রম</th>
              <th className="border border-black px-2 py-1.5 text-left">
                পণ্যের বিবরণ
              </th>
              <th className="border border-black px-2 py-1.5 text-right">
                পরিমাণ
              </th>
              <th className="border border-black px-2 py-1.5 text-right">দর</th>
              <th className="border border-black px-2 py-1.5 text-right">ছাড়</th>
              <th className="border border-black px-2 py-1.5 text-right">মোট</th>
            </tr>
          </thead>
          <tbody>
            {sale.items.map((item, idx) => (
              <tr key={idx}>
                <td className="border border-black px-2 py-1.5">
                  {toBanglaDigits(String(idx + 1))}
                </td>
                <td className="border border-black px-2 py-1.5">
                  {item.productNameBn || item.productName}
                </td>
                <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                  {toBanglaDigits(item.qty)} {item.unitNameBn}
                </td>
                <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                  {formatBDTBn(item.unitPrice)}
                </td>
                <td className="border border-black px-2 py-1.5 text-right whitespace-nowrap">
                  {toDec(item.discount).gt(0)
                    ? formatBDTBn(item.discount)
                    : "—"}
                </td>
                <td className="border border-black px-2 py-1.5 text-right font-medium whitespace-nowrap">
                  {formatBDTBn(item.lineTotal)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 flex items-start justify-between">
          <div className="max-w-xs space-y-1 text-xs">
            {sale.payments.length > 0 && (
              <div>
                <p className="font-semibold">পেমেন্ট বিবরণ:</p>
                {sale.payments.map((p, idx) => (
                  <p key={idx}>
                    {p.accountName}: {formatBDTBn(p.amount)}
                  </p>
                ))}
              </div>
            )}
            {shop.memoFooter && <p className="pt-2">{shop.memoFooter}</p>}
          </div>

          <div className="w-64 space-y-1 text-sm">
            <div className="flex justify-between">
              <span>সাবটোটাল:</span>
              <span>{formatBDTBn(sale.subtotal)}</span>
            </div>
            {discountDec.gt(0) && (
              <div className="flex justify-between">
                <span>মোট ছাড়:</span>
                <span>-{formatBDTBn(discountDec)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-black pt-1 text-base font-bold">
              <span>সর্বমোট:</span>
              <span>{formatBDTBn(sale.total)}</span>
            </div>
            <div className="flex justify-between">
              <span>পরিশোধ:</span>
              <span>{formatBDTBn(sale.paid)}</span>
            </div>
            {dueDec.gt(0) && (
              <div className="flex justify-between font-bold">
                <span>বাকি:</span>
                <span>{formatBDTBn(dueDec)}</span>
              </div>
            )}
            {changeDec.gt(0) && (
              <div className="flex justify-between">
                <span>ফেরত:</span>
                <span>{formatBDTBn(changeDec)}</span>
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
    </div>
  );
}
