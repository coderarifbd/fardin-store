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

export function formatShortAxis(val: number): string {
  const sign = val < 0 ? "-" : "";
  const abs = Math.abs(val);
  if (abs >= 100000) {
    const num = (abs / 100000).toFixed(1).replace(/\.0$/, "");
    return `${sign}${toBanglaDigits(num)} লাখ`;
  }
  if (abs >= 1000) {
    const num = (abs / 1000).toFixed(abs >= 10000 ? 0 : 1).replace(/\.0$/, "");
    return `${sign}${toBanglaDigits(num)} হাজার`;
  }
  return `${sign}${toBanglaDigits(String(Math.round(abs)))}`;
}

const AXIS_TICK_STYLE = {
  fontSize: 12,
  fontFamily: "var(--font-sans)",
  fill: "var(--muted-foreground)",
};

const TOOLTIP_STYLE = {
  fontFamily: "var(--font-sans)",
  fontSize: 13,
  fontVariantNumeric: "tabular-nums" as const,
};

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
          margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis
            dataKey="label"
            tick={AXIS_TICK_STYLE}
            interval="preserveStartEnd"
          />
          <YAxis
            tickFormatter={formatShortAxis}
            tick={AXIS_TICK_STYLE}
            width={68}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => formatBDTBn(Number(value ?? 0))}
            labelFormatter={(label) => `তারিখ: ${String(label)}`}
          />
          <Legend wrapperStyle={{ fontSize: 12, fontFamily: "var(--font-sans)" }} />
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
          margin={{ top: 10, right: 16, left: 8, bottom: 0 }}
        >
          <CartesianGrid strokeDasharray="3 3" opacity={0.3} />
          <XAxis dataKey="label" tick={AXIS_TICK_STYLE} />
          <YAxis
            tickFormatter={formatShortAxis}
            tick={AXIS_TICK_STYLE}
            width={68}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            formatter={(value) => formatBDTBn(Number(value ?? 0))}
          />
          <Legend wrapperStyle={{ fontSize: 12, fontFamily: "var(--font-sans)" }} />
          <Bar
            dataKey="netSales"
            name="নিট বিক্রয়"
            fill="#2563eb"
            radius={[3, 3, 0, 0]}
          />
          <Bar
            dataKey="grossProfit"
            name="মোট লাভ"
            fill="#0ea5e9"
            radius={[3, 3, 0, 0]}
          />
          <Bar
            dataKey="expenses"
            name="খরচ ও বেতন"
            fill="#f97316"
            radius={[3, 3, 0, 0]}
          />
          <Bar
            dataKey="netProfit"
            name="নিট লাভ"
            fill="#16a34a"
            radius={[3, 3, 0, 0]}
          />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
