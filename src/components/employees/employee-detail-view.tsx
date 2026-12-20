"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, Printer } from "lucide-react";
import { MonthlyCalendarGrid } from "@/components/employees/monthly-calendar-grid";
import { SalarySlip } from "@/components/print/salary-slip";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateBn } from "@/lib/dates";
import { formatYearMonthBn } from "@/lib/employee-labels";
import { formatBDT, toBanglaDigits } from "@/lib/money";
import type { EmployeeMonthlyAttendanceData } from "@/lib/services/attendance";
import type {
  EmployeeDetailData,
  EmployeeSalaryHistoryRow,
} from "@/lib/services/employees";
import type { SalarySlipData } from "@/lib/services/salary";
import type { ShopInfo } from "@/lib/services/setting";

interface EmployeeDetailViewProps {
  employee: EmployeeDetailData;
  monthlyAttendance: EmployeeMonthlyAttendanceData;
  shop: ShopInfo;
  backHref?: string;
}

export function EmployeeDetailView({
  employee,
  monthlyAttendance,
  shop,
  backHref = "/employees",
}: EmployeeDetailViewProps) {
  const [printingSlip, setPrintingSlip] = useState<SalarySlipData | null>(null);

  useEffect(() => {
    const handleAfterPrint = () => setPrintingSlip(null);
    window.addEventListener("afterprint", handleAfterPrint);
    return () => window.removeEventListener("afterprint", handleAfterPrint);
  }, []);

  const handlePrintSlip = (row: EmployeeSalaryHistoryRow) => {
    const [y, m] = row.month.split("-").map(Number);
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    setPrintingSlip({
      id: row.id,
      employeeId: employee.id,
      employeeName: employee.name,
      employeePhone: employee.phone,
      employeeDesignation: employee.designation,
      month: row.month,
      daysInMonth,
      presentDays: row.presentDays,
      absentDays: row.absentDays,
      halfDays: row.halfDays,
      leaveDays: row.leaveDays,
      basic: row.basic,
      bonus: row.bonus,
      deduction: row.deduction,
      advanceAdjusted: row.advanceAdjusted,
      netPaid: row.netPaid,
      accountName: row.accountName,
      paidAt: row.paidAt,
      note: row.note,
      createdByName: shop.shopName,
    });
    window.setTimeout(() => window.print(), 80);
  };

  return (
    <div className="space-y-6">
      <div className="space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            {backHref && (
              <LinkButton
                variant="ghost"
                size="icon"
                href={backHref}
                aria-label="ফিরে যান"
              >
                <ArrowLeft className="size-4" />
              </LinkButton>
            )}
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight">
                  {employee.name}
                </h1>
                <Badge variant={employee.isActive ? "secondary" : "outline"}>
                  {employee.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                </Badge>
              </div>
              <p className="text-sm text-muted-foreground">
                {employee.designation ?? "কর্মচারী"} • যোগদান:{" "}
                {formatDateBn(employee.joinDate)}
                {employee.phone ? ` • ফোন: ${employee.phone}` : ""}
              </p>
            </div>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid gap-4 sm:grid-cols-3">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>মাসিক মূল বেতন</CardDescription>
              <CardTitle className="tabular-nums text-2xl">
                {formatBDT(employee.monthlySalary)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>বর্তমান বকেয়া অগ্রিম</CardDescription>
              <CardTitle className="tabular-nums text-2xl text-amber-700 dark:text-amber-400">
                {formatBDT(employee.outstandingAdvance)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>ঠিকানা / ইউজার</CardDescription>
              <CardTitle className="text-base font-medium">
                {employee.address ?? "—"}
              </CardTitle>
              {employee.userName && (
                <CardDescription>
                  লিংকড ইউজার: {employee.userName}
                </CardDescription>
              )}
            </CardHeader>
          </Card>
        </div>

        {/* This Month's Attendance */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {formatYearMonthBn(monthlyAttendance.yearMonth)} — হাজিরা
              সারসংক্ষেপ
            </CardTitle>
          </CardHeader>
          <CardContent>
            <MonthlyCalendarGrid data={monthlyAttendance} />
          </CardContent>
        </Card>

        {/* Advance History */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              অগ্রিমের ইতিহাস ({toBanglaDigits(String(employee.advances.length))}{" "}
              টি)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {employee.advances.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                কোনো অগ্রিম রেকর্ড নেই
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>তারিখ</TableHead>
                      <TableHead>অ্যাকাউন্ট</TableHead>
                      <TableHead className="text-right">মোট অগ্রিম</TableHead>
                      <TableHead className="text-right">সমন্বয় হয়েছে</TableHead>
                      <TableHead className="text-right">বকেয়া</TableHead>
                      <TableHead>স্ট্যাটাস</TableHead>
                      <TableHead>নোট</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employee.advances.map((adv) => (
                      <TableRow key={adv.id}>
                        <TableCell className="whitespace-nowrap text-sm">
                          {formatDateBn(adv.date)}
                        </TableCell>
                        <TableCell className="text-sm">
                          {adv.accountName}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {formatBDT(adv.amount)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm text-muted-foreground">
                          {formatBDT(adv.settledAmount)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-semibold">
                          {formatBDT(adv.remainingAmount)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={adv.isSettled ? "secondary" : "outline"}
                          >
                            {adv.isSettled ? "সমন্বিত" : "বকেয়া"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {adv.note ?? "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Salary History */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              বেতনের ইতিহাস ({toBanglaDigits(String(employee.salaries.length))}{" "}
              টি)
            </CardTitle>
          </CardHeader>
          <CardContent>
            {employee.salaries.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">
                এখনো কোনো বেতন পরিশোধ রেকর্ড নেই
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>মাস</TableHead>
                      <TableHead className="text-right">মূল বেতন</TableHead>
                      <TableHead className="text-right">বোনাস</TableHead>
                      <TableHead className="text-right">কর্তন</TableHead>
                      <TableHead className="text-right">অগ্রিম কাটা</TableHead>
                      <TableHead className="text-right">নিট পরিশোধ</TableHead>
                      <TableHead>স্ট্যাটাস</TableHead>
                      <TableHead className="text-right">স্লিপ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {employee.salaries.map((sal) => (
                      <TableRow key={sal.id}>
                        <TableCell className="whitespace-nowrap font-medium">
                          {formatYearMonthBn(sal.month)}
                          <p className="text-xs text-muted-foreground">
                            {formatDateBn(sal.paidAt)} • {sal.accountName}
                          </p>
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {formatBDT(sal.basic)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {formatBDT(sal.bonus)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {formatBDT(sal.deduction)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm">
                          {formatBDT(sal.advanceAdjusted)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-sm font-bold">
                          {formatBDT(sal.netPaid)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              sal.status === "POSTED"
                                ? "secondary"
                                : "destructive"
                            }
                          >
                            {sal.status === "POSTED" ? "পরিশোধিত" : "বাতিল"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {sal.status === "POSTED" && (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() => handlePrintSlip(sal)}
                            >
                              <Printer className="mr-1 size-3.5" />
                              স্লিপ
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Printable A4 Salary Slip */}
      {printingSlip && <SalarySlip slip={printingSlip} shop={shop} printOnly />}
    </div>
  );
}
