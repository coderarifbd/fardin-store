import { Suspense } from "react";
import { formatInTimeZone } from "date-fns-tz";
import {
  ReportsView,
  type ReportsPayload,
  type ReportTabKey,
} from "@/components/reports/reports-view";
import { requirePageRole } from "@/lib/auth-helpers";
import {
  dayRange,
  DHAKA_TZ,
  dhakaNow,
  fiscalYearRange,
  formatDateBn,
  monthRange,
} from "@/lib/dates";
import { formatYearMonthBn } from "@/lib/employee-labels";
import { toBanglaDigits } from "@/lib/money";
import { measurePageLoad } from "@/lib/perf";
import {
  getCashFlow,
  getDayClosing,
  getDues,
  getExpensesByCategory,
  getProfitAndLoss,
  getPurchasesBySupplier,
  getSalesByCashier,
  getSalesByCustomer,
  getSalesByProduct,
  getStockValuation,
  getTrend,
} from "@/lib/services/report";
import { getFullSettings, type ShopInfo } from "@/lib/services/setting";

const VALID_TABS = new Set<ReportTabKey>([
  "daily",
  "monthly",
  "yearly",
  "products",
  "customers",
  "cashiers",
  "suppliers",
  "expenses",
  "stock",
  "dues",
  "cashflow",
]);

const TAB_TITLES: Record<ReportTabKey, string> = {
  daily: "দৈনিক ক্লোজিং ও লাভ-ক্ষতি রিপোর্ট",
  monthly: "মাসিক আয়-ব্যয় ও লাভ-ক্ষতি রিপোর্ট",
  yearly: "বার্ষিক আয়-ব্যয় ও লাভ-ক্ষতি রিপোর্ট",
  products: "পণ্যভিত্তিক বিক্রয় ও লাভ রিপোর্ট",
  customers: "কাস্টমারভিত্তিক বিক্রয় রিপোর্ট",
  cashiers: "ক্যাশিয়ারভিত্তিক বিক্রয় রিপোর্ট",
  suppliers: "সাপ্লায়ারভিত্তিক ক্রয় রিপোর্ট",
  expenses: "খাতভিত্তিক খরচ রিপোর্ট",
  stock: "স্টক মূল্যায়ন রিপোর্ট",
  dues: "পাওনা ও দেনা (বাকি) রিপোর্ট",
  cashflow: "ক্যাশ ফ্লো রিপোর্ট",
};

interface ReportsPageProps {
  searchParams: Promise<{
    tab?: string;
    date?: string;
    month?: string;
    year?: string;
    from?: string;
    to?: string;
  }>;
}

async function ReportsContent({ searchParams }: ReportsPageProps) {
  await requirePageRole("OWNER", "MANAGER");
  const sp = await searchParams;

  const now = dhakaNow();
  const todayYmd = formatInTimeZone(now, DHAKA_TZ, "yyyy-MM-dd");
  const curYear = Number(formatInTimeZone(now, DHAKA_TZ, "yyyy"));
  const curMonth = Number(formatInTimeZone(now, DHAKA_TZ, "M"));
  const curYm = `${curYear}-${String(curMonth).padStart(2, "0")}`;

  const tab: ReportTabKey =
    sp.tab && VALID_TABS.has(sp.tab as ReportTabKey)
      ? (sp.tab as ReportTabKey)
      : "daily";

  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
  const ymRe = /^\d{4}-(0[1-9]|1[0-2])$/;
  const yearRe = /^\d{4}$/;

  const dateYmd = sp.date && ymdRe.test(sp.date) ? sp.date : todayYmd;
  const monthYm = sp.month && ymRe.test(sp.month) ? sp.month : curYm;
  const yearStr = sp.year && yearRe.test(sp.year) ? sp.year : String(curYear);

  const hasCustom = Boolean(
    sp.from && sp.to && ymdRe.test(sp.from) && ymdRe.test(sp.to),
  );

  // Start settings fetch immediately — only await before report queries if yearly needs fiscalStartMonth
  const fullSettingsPromise = getFullSettings();

  let rangeStart: Date;
  let rangeEnd: Date;
  let fromYmd: string;
  let toYmd: string;
  let rangeLabelBn: string;

  if (hasCustom) {
    fromYmd = sp.from!;
    toYmd = sp.to!;
    rangeStart = dayRange(fromYmd).start;
    rangeEnd = dayRange(toYmd).end;
    rangeLabelBn = `${formatDateBn(fromYmd)} থেকে ${formatDateBn(toYmd)}`;
  } else if (tab === "daily") {
    const r = dayRange(dateYmd);
    rangeStart = r.start;
    rangeEnd = r.end;
    fromYmd = dateYmd;
    toYmd = dateYmd;
    rangeLabelBn = formatDateBn(dateYmd);
  } else if (tab === "monthly") {
    const [y, m] = monthYm.split("-").map(Number);
    const r = monthRange(y, m);
    rangeStart = r.start;
    rangeEnd = r.end;
    fromYmd = formatInTimeZone(r.start, DHAKA_TZ, "yyyy-MM-dd");
    toYmd = formatInTimeZone(r.end, DHAKA_TZ, "yyyy-MM-dd");
    rangeLabelBn = formatYearMonthBn(monthYm);
  } else if (tab === "yearly") {
    const fiscalStartMonth = (await fullSettingsPromise).fiscalYearStartMonth;
    const yNum = Number(yearStr);
    const r = fiscalYearRange(yNum, fiscalStartMonth);
    rangeStart = r.start;
    rangeEnd = r.end;
    fromYmd = formatInTimeZone(r.start, DHAKA_TZ, "yyyy-MM-dd");
    toYmd = formatInTimeZone(r.end, DHAKA_TZ, "yyyy-MM-dd");
    rangeLabelBn =
      fiscalStartMonth === 1
        ? `${toBanglaDigits(yearStr)} সাল`
        : `${toBanglaDigits(String(yNum))}–${toBanglaDigits(String(yNum + 1))} অর্থবছর (${formatDateBn(fromYmd)} – ${formatDateBn(toYmd)})`;
  } else {
    const r = monthRange(curYear, curMonth);
    rangeStart = r.start;
    rangeEnd = r.end;
    fromYmd = formatInTimeZone(r.start, DHAKA_TZ, "yyyy-MM-dd");
    toYmd = formatInTimeZone(r.end, DHAKA_TZ, "yyyy-MM-dd");
    rangeLabelBn = `${formatDateBn(fromYmd)} থেকে ${formatDateBn(toYmd)}`;
  }

  const exportParams = new URLSearchParams({ tab });
  if (hasCustom) {
    exportParams.set("from", fromYmd);
    exportParams.set("to", toYmd);
  } else if (tab === "daily") {
    exportParams.set("date", dateYmd);
  } else if (tab === "monthly") {
    exportParams.set("month", monthYm);
  } else if (tab === "yearly") {
    exportParams.set("year", yearStr);
  } else {
    exportParams.set("from", fromYmd);
    exportParams.set("to", toYmd);
  }

  const payload: ReportsPayload = {
    tab,
    titleBn: TAB_TITLES[tab],
    rangeLabelBn,
    exportQuery: exportParams.toString(),
    filters: {
      date: dateYmd,
      month: monthYm,
      year: yearStr,
      from: fromYmd,
      to: toYmd,
    },
  };

  const fullSettings = await measurePageLoad(`/reports?tab=${tab}`, async () => {
    const reportPromise = (async () => {
      if (tab === "daily") {
        const [dayClosing, pnl] = await Promise.all([
          getDayClosing(dateYmd),
          getProfitAndLoss(rangeStart, rangeEnd),
        ]);
        payload.dayClosing = dayClosing;
        payload.pnl = pnl;
      } else if (tab === "monthly") {
        const [pnl, trend] = await Promise.all([
          getProfitAndLoss(rangeStart, rangeEnd),
          getTrend(rangeStart, rangeEnd, "day"),
        ]);
        payload.pnl = pnl;
        payload.trend = trend;
      } else if (tab === "yearly") {
        const [pnl, trend] = await Promise.all([
          getProfitAndLoss(rangeStart, rangeEnd),
          getTrend(rangeStart, rangeEnd, "month"),
        ]);
        payload.pnl = pnl;
        payload.trend = trend;
      } else if (tab === "products") {
        payload.products = await getSalesByProduct(rangeStart, rangeEnd);
      } else if (tab === "customers") {
        payload.customers = await getSalesByCustomer(rangeStart, rangeEnd);
      } else if (tab === "cashiers") {
        payload.cashiers = await getSalesByCashier(rangeStart, rangeEnd);
      } else if (tab === "suppliers") {
        payload.suppliers = await getPurchasesBySupplier(rangeStart, rangeEnd);
      } else if (tab === "expenses") {
        payload.expenses = await getExpensesByCategory(rangeStart, rangeEnd);
      } else if (tab === "stock") {
        payload.stock = await getStockValuation();
      } else if (tab === "dues") {
        payload.dues = await getDues();
      } else if (tab === "cashflow") {
        payload.cashFlow = await getCashFlow(rangeStart, rangeEnd);
      }
    })();

    const [settings] = await Promise.all([fullSettingsPromise, reportPromise]);
    return settings;
  });

  const shop: ShopInfo = {
    shopName: fullSettings.shopName,
    address: fullSettings.address,
    phone: fullSettings.phone,
    logoUrl: fullSettings.logoUrl,
    memoFooter: fullSettings.memoFooter,
    showBanglaDigitsOnMemo: fullSettings.showBanglaDigitsOnMemo,
    defaultPrintSize: fullSettings.defaultPrintSize,
  };

  return (
    <ReportsView
      key={`${tab}-${fromYmd}-${toYmd}-${dateYmd}-${monthYm}-${yearStr}`}
      payload={payload}
      shop={shop}
    />
  );
}

export default function ReportsPage(props: ReportsPageProps) {
  return (
    <Suspense
      fallback={
        <div className="space-y-4">
          <div className="h-10 w-56 animate-pulse rounded-lg bg-muted" />
          <div className="h-96 animate-pulse rounded-xl border bg-card" />
        </div>
      }
    >
      <ReportsContent searchParams={props.searchParams} />
    </Suspense>
  );
}
