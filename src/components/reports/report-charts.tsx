"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type { TrendBucketPoint } from "@/lib/services/report";

function formatShortAxis(val: number): string {
  if (Math.abs(val) >= 100000) {
    return `${toBanglaDigits((val / 100000).toFixed(1))}লাখ`;
  }
  if (Math.abs(val) >= 1000) {
    return `${toBanglaDigits((val / 1000).toFixed(0))}হাজার`;
  }
  return toBanglaDigits(String(Math.round(val)));
}

interface TrendLineChartProps {
  data: TrendBucketPoint[];
  mode: "monthly" | "dashboard30";
}

export function TrendLineChart({ data, mode }: TrendLineChartProps) {
  return (
    <div className="h-72 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={data}
          margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="label"
            tick={{ fontSize: 11 }}
            interval="preserveStartEnd"
          />
          <YAxis tickFormatter={formatShortAxis} tick={{ fontSize: 11 }} width={58} />
          <Tooltip
            formatter={(value) => formatBDTBn(Number(value ?? 0))}
            labelFormatter={(label) => `দিন: ${String(label)}`}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="netSales"
            name="নিট বিক্রয়"
            stroke="#2563eb"
            strokeWidth={2}
            dot={false}
          />
          {mode === "dashboard30" ? (
            <Line
              type="monotone"
              dataKey="grossProfit"
              name="মোট লাভ"
              stroke="#16a34a"
              strokeWidth={2}
              dot={false}
            />
          ) : (
            <Line
              type="monotone"
              dataKey="netProfit"
              name="নিট লাভ"
              stroke="#16a34a"
              strokeWidth={2}
              dot={false}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

interface YearlyBarChartProps {
  data: TrendBucketPoint[];
}

export function YearlyBarChart({ data }: YearlyBarChartProps) {
  return (
    <div className="h-80 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart
          data={data}
          margin={{ top: 10, right: 16, left: 4, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tickFormatter={formatShortAxis} tick={{ fontSize: 11 }} width={58} />
          <Tooltip formatter={(value) => formatBDTBn(Number(value ?? 0))} />
          <Legend />
          <Bar dataKey="netSales" name="নিট বিক্রয়" fill="#2563eb" radius={[3, 3, 0, 0]} />
          <Bar dataKey="grossProfit" name="মোট লাভ" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
          <Bar dataKey="expenses" name="খরচ ও বেতন" fill="#f97316" radius={[3, 3, 0, 0]} />
          <Bar dataKey="netProfit" name="নিট লাভ" fill="#16a34a" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
