"use client";

import { PrintDocument } from "@/components/print/print-document";
import { formatDateBn } from "@/lib/dates";
import { formatYearMonthBn } from "@/lib/employee-labels";
import { formatBDTBn, toBanglaDigits, toDec } from "@/lib/money";
import type { SalarySlipData } from "@/lib/services/salary";
import type { ShopInfo } from "@/lib/services/setting";

interface SalarySlipProps {
  slip: SalarySlipData;
  shop: ShopInfo;
  printOnly?: boolean;
}

export function SalarySlip({ slip, shop, printOnly = false }: SalarySlipProps) {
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
            বেতন স্লিপ (Salary Slip) — {formatYearMonthBn(slip.month)}
          </p>
        </div>

        <div className="my-4 flex flex-col justify-between gap-2 sm:flex-row">
          <div className="space-y-0.5">
            <p className="font-semibold">কর্মচারী: {slip.employeeName}</p>
            {slip.employeeDesignation && (
              <p>পদবি: {slip.employeeDesignation}</p>
            )}
            {slip.employeePhone && (
              <p>ফোন: {toBanglaDigits(slip.employeePhone)}</p>
            )}
          </div>
          <div className="space-y-0.5 sm:text-right">
            <p className="font-semibold">মাস: {formatYearMonthBn(slip.month)}</p>
            <p>পরিশোধের তারিখ: {formatDateBn(slip.paidAt)}</p>
            <p>অ্যাকাউন্ট: {slip.accountName}</p>
            <p>প্রদানকারী: {slip.createdByName}</p>
          </div>
        </div>

        {/* Attendance Summary */}
        <div className="mb-4">
          <p className="mb-1.5 text-xs font-semibold">হাজিরা সারসংক্ষেপ:</p>
          <table className="w-full border-collapse border border-black text-center text-xs">
            <thead>
              <tr className="border-b border-black">
                <th className="border border-black px-2 py-1">মাসের দিন</th>
                <th className="border border-black px-2 py-1">উপস্থিত</th>
                <th className="border border-black px-2 py-1">অনুপস্থিত</th>
                <th className="border border-black px-2 py-1">অর্ধদিবস</th>
                <th className="border border-black px-2 py-1">ছুটি</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-black px-2 py-1.5 tabular-nums">
                  {toBanglaDigits(String(slip.daysInMonth))} দিন
                </td>
                <td className="border border-black px-2 py-1.5 tabular-nums">
                  {toBanglaDigits(String(slip.presentDays))} দিন
                </td>
                <td className="border border-black px-2 py-1.5 tabular-nums">
                  {toBanglaDigits(String(slip.absentDays))} দিন
                </td>
                <td className="border border-black px-2 py-1.5 tabular-nums">
                  {toBanglaDigits(String(slip.halfDays))} দিন
                </td>
                <td className="border border-black px-2 py-1.5 tabular-nums">
                  {toBanglaDigits(String(slip.leaveDays))} দিন
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Salary Breakdown */}
        <table className="w-full border-collapse border border-black text-sm">
          <thead>
            <tr className="border-b-2 border-black">
              <th className="border border-black px-3 py-1.5 text-left">বিবরণ</th>
              <th className="border border-black px-3 py-1.5 text-right">
                টাকা
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border border-black px-3 py-1.5">
                মূল বেতন (Basic Salary)
              </td>
              <td className="border border-black px-3 py-1.5 text-right tabular-nums">
                {formatBDTBn(slip.basic)}
              </td>
            </tr>
            {toDec(slip.bonus).gt(0) && (
              <tr>
                <td className="border border-black px-3 py-1.5">
                  বোনাস (Bonus)
                </td>
                <td className="border border-black px-3 py-1.5 text-right tabular-nums">
                  +{formatBDTBn(slip.bonus)}
                </td>
              </tr>
            )}
            {toDec(slip.deduction).gt(0) && (
              <tr>
                <td className="border border-black px-3 py-1.5">
                  কর্তন (অনুপস্থিতি ও অন্যান্য)
                </td>
                <td className="border border-black px-3 py-1.5 text-right tabular-nums">
                  −{formatBDTBn(slip.deduction)}
                </td>
              </tr>
            )}
            {toDec(slip.advanceAdjusted).gt(0) && (
              <tr>
                <td className="border border-black px-3 py-1.5">
                  অগ্রিম সমন্বয় (Advance Adjusted)
                </td>
                <td className="border border-black px-3 py-1.5 text-right tabular-nums">
                  −{formatBDTBn(slip.advanceAdjusted)}
                </td>
              </tr>
            )}
            <tr className="border-t-2 border-black text-base font-bold">
              <td className="border border-black px-3 py-2">
                নিট পরিশোধিত বেতন (Net Paid)
              </td>
              <td className="border border-black px-3 py-2 text-right tabular-nums">
                {formatBDTBn(slip.netPaid)}
              </td>
            </tr>
          </tbody>
        </table>

        {slip.note && (
          <p className="mt-3 text-xs">
            <span className="font-semibold">নোট: </span>
            {slip.note}
          </p>
        )}

        <div className="mt-16 grid grid-cols-2 gap-12 text-center text-xs">
          <div className="border-t border-black pt-1">কর্মচারীর স্বাক্ষর</div>
          <div className="border-t border-black pt-1">কর্তৃপক্ষের স্বাক্ষর</div>
        </div>

        {shop.memoFooter && (
          <p className="mt-8 border-t border-black pt-2 text-center text-xs">
            {shop.memoFooter}
          </p>
        )}
      </div>
    </PrintDocument>
  );
}
