"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Calculator,
  DatabaseBackup,
  FileSpreadsheet,
  History,
  Loader2,
  ReceiptText,
  Ruler,
  Save,
  ShieldCheck,
  Store,
  Trash2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { updateSettingsAction } from "@/actions/setting";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { FullSettingData } from "@/lib/services/setting";

const MONTHS_BN = [
  { value: 1, label: "জানুয়ারি (January)" },
  { value: 2, label: "ফেব্রুয়ারি (February)" },
  { value: 3, label: "মার্চ (March)" },
  { value: 4, label: "এপ্রিল (April)" },
  { value: 5, label: "মে (May)" },
  { value: 6, label: "জুন (June)" },
  { value: 7, label: "জুলাই (July)" },
  { value: 8, label: "আগস্ট (August)" },
  { value: 9, label: "সেপ্টেম্বর (September)" },
  { value: 10, label: "অক্টোবর (October)" },
  { value: 11, label: "নভেম্বর (November)" },
  { value: 12, label: "ডিসেম্বর (December)" },
] as const;

const MAX_LOGO_BYTES = 200 * 1024; // 200 KB

interface SettingsViewProps {
  initial: FullSettingData;
}

export function SettingsView({ initial }: SettingsViewProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [shopName, setShopName] = useState(initial.shopName);
  const [address, setAddress] = useState(initial.address);
  const [phone, setPhone] = useState(initial.phone);
  const [logoUrl, setLogoUrl] = useState<string | null>(initial.logoUrl);
  const [memoFooter, setMemoFooter] = useState(initial.memoFooter ?? "");

  const [invoicePrefix, setInvoicePrefix] = useState(initial.invoicePrefix);
  const [purchasePrefix, setPurchasePrefix] = useState(initial.purchasePrefix);
  const [showBanglaDigitsOnMemo, setShowBanglaDigitsOnMemo] = useState(
    initial.showBanglaDigitsOnMemo,
  );
  const [defaultPrintSize, setDefaultPrintSize] = useState<"80mm" | "a4">(
    initial.defaultPrintSize,
  );

  const [allowNegativeStock, setAllowNegativeStock] = useState(
    initial.allowNegativeStock,
  );
  const [cashierMaxDiscountPct, setCashierMaxDiscountPct] = useState(
    initial.cashierMaxDiscountPct,
  );
  const [cashierExpenseLimit, setCashierExpenseLimit] = useState(
    initial.cashierExpenseLimit,
  );
  const [defaultSaleUnitMode, setDefaultSaleUnitMode] = useState<
    "PRODUCT_DEFAULT" | "BASE_UNIT"
  >(initial.defaultSaleUnitMode);

  const [fiscalYearStartMonth, setFiscalYearStartMonth] = useState(
    initial.fiscalYearStartMonth,
  );
  const [defaultLowStock, setDefaultLowStock] = useState(
    initial.defaultLowStock,
  );

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      toast.error("শুধুমাত্র PNG, JPG বা WebP ছবি আপলোড করুন");
      e.target.value = "";
      return;
    }
    if (file.size > MAX_LOGO_BYTES) {
      toast.error("লোগো ফাইলের সাইজ ২০০ KB এর কম হতে হবে");
      e.target.value = "";
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setLogoUrl(reader.result);
        toast.success("লোগো প্রিভিউ লোড হয়েছে — সংরক্ষণ করুন");
      }
    };
    reader.onerror = () => {
      toast.error("লোগো ফাইল পড়া যায়নি");
    };
    reader.readAsDataURL(file);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = await updateSettingsAction({
        shopName,
        address,
        phone,
        logoUrl: logoUrl ?? null,
        memoFooter: memoFooter.trim() || null,
        invoicePrefix,
        purchasePrefix,
        showBanglaDigitsOnMemo,
        defaultPrintSize,
        allowNegativeStock,
        cashierMaxDiscountPct,
        cashierExpenseLimit,
        defaultSaleUnitMode,
        fiscalYearStartMonth,
        defaultLowStock,
      });

      if (!res.success) {
        toast.error(res.error ?? "সেটিংস সংরক্ষণ করা যায়নি");
        return;
      }

      toast.success("সেটিংস সংরক্ষণ হয়েছে এবং সাথে সাথে কার্যকর হয়েছে");
      router.refresh();
    });
  };

  const selectedMonthLabel =
    MONTHS_BN.find((m) => m.value === fiscalYearStartMonth)?.label ??
    "জানুয়ারি (January)";

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">সেটিংস</h1>
          <p className="text-sm text-muted-foreground">
            দোকানের তথ্য, মেমো, বিক্রয় নিয়ম, হিসাব ও সিস্টেম ব্যবস্থাপনা
          </p>
        </div>
        <Button
          type="button"
          onClick={handleSave}
          disabled={isPending}
          className="w-full sm:w-auto"
        >
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              সংরক্ষণ হচ্ছে...
            </>
          ) : (
            <>
              <Save className="mr-2 size-4" />
              সেটিংস সংরক্ষণ করুন
            </>
          )}
        </Button>
      </div>

      {/* Quick Admin Tool Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="transition-colors hover:border-primary/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Ruler className="size-4 text-primary" />
              ইউনিট ম্যানেজমেন্ট
            </CardTitle>
            <CardDescription className="text-xs">
              গজ, মিটার, ফুট, পিস, কয়েল, বক্স
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <LinkButton href="/settings/units" variant="outline" size="sm">
              খুলুন
              <ArrowRight className="ml-1 size-3.5" />
            </LinkButton>
          </CardContent>
        </Card>

        <Card className="transition-colors hover:border-primary/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <History className="size-4 text-primary" />
              অডিট লগ
            </CardTitle>
            <CardDescription className="text-xs">
              সব পরিবর্তন ও কাজের ইতিহাস দেখুন
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <LinkButton href="/settings/audit" variant="outline" size="sm">
              অডিট লগ দেখুন
              <ArrowRight className="ml-1 size-3.5" />
            </LinkButton>
          </CardContent>
        </Card>

        <Card className="transition-colors hover:border-primary/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <FileSpreadsheet className="size-4 text-primary" />
              বাল্ক ইমপোর্ট (Excel)
            </CardTitle>
            <CardDescription className="text-xs">
              প্রোডাক্ট, কাস্টমার ও সাপ্লায়ার আপলোড
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <LinkButton href="/settings/import" variant="outline" size="sm">
              ইমপোর্ট করুন
              <ArrowRight className="ml-1 size-3.5" />
            </LinkButton>
          </CardContent>
        </Card>

        <Card className="transition-colors hover:border-primary/40">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <DatabaseBackup className="size-4 text-primary" />
              ব্যাকআপ ও রিস্টোর
            </CardTitle>
            <CardDescription className="text-xs">
              সম্পূর্ণ ডেটাবেস ZIP ডাউনলোড
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-0">
            <LinkButton href="/settings/backup" variant="outline" size="sm">
              ব্যাকআপ পেজ
              <ArrowRight className="ml-1 size-3.5" />
            </LinkButton>
          </CardContent>
        </Card>
      </div>

      {/* Main Tabbed Settings Form */}
      <form onSubmit={handleSave} className="space-y-4">
        <Tabs defaultValue="shop" className="space-y-4">
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
            <TabsTrigger value="shop" className="gap-1.5">
              <Store className="size-4" />
              দোকানের তথ্য
            </TabsTrigger>
            <TabsTrigger value="memo" className="gap-1.5">
              <ReceiptText className="size-4" />
              মেমো ও নম্বর
            </TabsTrigger>
            <TabsTrigger value="sales" className="gap-1.5">
              <ShieldCheck className="size-4" />
              বিক্রয় নিয়ম
            </TabsTrigger>
            <TabsTrigger value="accounting" className="gap-1.5">
              <Calculator className="size-4" />
              হিসাব
            </TabsTrigger>
            <TabsTrigger value="units" className="gap-1.5">
              <Ruler className="size-4" />
              ইউনিট
            </TabsTrigger>
          </TabsList>

          {/* Tab 1: Shop Info */}
          <TabsContent value="shop">
            <Card>
              <CardHeader>
                <CardTitle>দোকানের তথ্য</CardTitle>
                <CardDescription>
                  এই তথ্যগুলো টপ বার, মেমো ও প্রিন্ট রিপোর্টে দেখানো হয়
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="shopName">দোকানের নাম *</Label>
                    <Input
                      id="shopName"
                      value={shopName}
                      onChange={(e) => setShopName(e.target.value)}
                      required
                      disabled={isPending}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="phone">ফোন নম্বর</Label>
                    <Input
                      id="phone"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      disabled={isPending}
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="address">দোকানের ঠিকানা</Label>
                  <Input
                    id="address"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="বাজার, উপজেলা, জেলা"
                    disabled={isPending}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="memoFooter">মেমো ফুটার বার্তা</Label>
                  <Input
                    id="memoFooter"
                    value={memoFooter}
                    onChange={(e) => setMemoFooter(e.target.value)}
                    placeholder="বিক্রিত পণ্য ফেরত বা পরিবর্তনের জন্য মেমো সাথে আনুন।"
                    disabled={isPending}
                  />
                  <p className="text-xs text-muted-foreground">
                    ৮০মিমি ও A4 বিক্রয় মেমোর নিচে প্রিন্ট হবে।
                  </p>
                </div>

                {/* Logo Upload */}
                <div className="space-y-2 rounded-lg border p-4">
                  <Label htmlFor="logoFile">দোকানের লোগো (ঐচ্ছিক)</Label>
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    {logoUrl ? (
                      <div className="flex items-center gap-3">
                        <div className="flex h-16 w-28 items-center justify-center rounded-md border bg-white p-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={logoUrl}
                            alt="দোকানের লোগো"
                            className="max-h-14 max-w-full object-contain"
                          />
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setLogoUrl(null)}
                          disabled={isPending}
                        >
                          <Trash2 className="mr-1.5 size-3.5" />
                          লোগো মুছুন
                        </Button>
                      </div>
                    ) : (
                      <div className="text-xs text-muted-foreground">
                        কোনো লোগো নির্বাচন করা হয়নি
                      </div>
                    )}

                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium hover:bg-muted">
                      <Upload className="size-3.5" />
                      ছবি নির্বাচন করুন
                      <input
                        id="logoFile"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleLogoFile}
                        disabled={isPending}
                        className="hidden"
                      />
                    </label>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    সর্বোচ্চ ২০০ KB (PNG, JPG বা WebP)। লোগোটি অপ্টিমাইজড Data URL
                    হিসেবে ডেটাবেসে সংরক্ষিত থাকে, ফলে সার্ভারলেস হোস্টিং ও ব্যাকআপে
                    নিরাপদ থাকে।
                  </p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 2: Memo & Numbering */}
          <TabsContent value="memo">
            <Card>
              <CardHeader>
                <CardTitle>মেমো ও নম্বর সেটিংস</CardTitle>
                <CardDescription>
                  বিক্রয়/ক্রয় ইনভয়েস প্রিফিক্স এবং প্রিন্ট ফরম্যাট নির্ধারণ করুন
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="invoicePrefix">বিক্রয় মেমো প্রিফিক্স *</Label>
                    <Input
                      id="invoicePrefix"
                      value={invoicePrefix}
                      onChange={(e) =>
                        setInvoicePrefix(e.target.value.toUpperCase())
                      }
                      placeholder="INV"
                      disabled={isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                      উদাহরণ: {invoicePrefix || "INV"}-20261220-0001
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="purchasePrefix">ক্রয় ইনভয়েস প্রিফিক্স *</Label>
                    <Input
                      id="purchasePrefix"
                      value={purchasePrefix}
                      onChange={(e) =>
                        setPurchasePrefix(e.target.value.toUpperCase())
                      }
                      placeholder="PUR"
                      disabled={isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                      উদাহরণ: {purchasePrefix || "PUR"}-202612-0001
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>ডিফল্ট প্রিন্ট সাইজ</Label>
                    <Select
                      value={defaultPrintSize}
                      onValueChange={(v) =>
                        setDefaultPrintSize(v === "a4" ? "a4" : "80mm")
                      }
                      disabled={isPending}
                    >
                      <SelectTrigger>
                        {defaultPrintSize === "a4"
                          ? "A4 পেপার (বড় মেমো)"
                          : "৮০মিমি থার্মাল প্রিন্টার (রসিদ)"}
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="80mm">
                          ৮০মিমি থার্মাল প্রিন্টার (রসিদ)
                        </SelectItem>
                        <SelectItem value="a4">A4 পেপার (বড় মেমো)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="flex items-start gap-3 rounded-lg border p-3">
                    <input
                      id="showBanglaDigitsOnMemo"
                      type="checkbox"
                      checked={showBanglaDigitsOnMemo}
                      onChange={(e) =>
                        setShowBanglaDigitsOnMemo(e.target.checked)
                      }
                      disabled={isPending}
                      className="mt-1 size-4 accent-primary"
                    />
                    <div>
                      <Label
                        htmlFor="showBanglaDigitsOnMemo"
                        className="cursor-pointer font-medium"
                      >
                        মেমোতে বাংলা সংখ্যা দেখান
                      </Label>
                      <p className="text-xs text-muted-foreground">
                        চালু থাকলে মেমোতে ৳ ১,২৫০.০০ আকারে প্রিন্ট হবে; বন্ধ থাকলে
                        ৳ 1,250.00।
                      </p>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 3: Sales Rules */}
          <TabsContent value="sales">
            <Card>
              <CardHeader>
                <CardTitle>বিক্রয় ও ক্যাশিয়ার নিয়ম</CardTitle>
                <CardDescription>
                  স্টক সীমা, ক্যাশিয়ার ছাড়, দৈনিক খরচ সীমা ও ডিফল্ট ইউনিট নিয়ম
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-start gap-3 rounded-lg border p-3">
                  <input
                    id="allowNegativeStock"
                    type="checkbox"
                    checked={allowNegativeStock}
                    onChange={(e) => setAllowNegativeStock(e.target.checked)}
                    disabled={isPending}
                    className="mt-1 size-4 accent-primary"
                  />
                  <div>
                    <Label
                      htmlFor="allowNegativeStock"
                      className="cursor-pointer font-medium"
                    >
                      নেগেটিভ স্টকে বিক্রয় অনুমোদন করুন (Allow Negative Stock)
                    </Label>
                    <p className="text-xs text-muted-foreground">
                      বন্ধ থাকাই নিরাপদ। চালু করলে স্টক ০ হলেও POS থেকে বিক্রি করা
                      যাবে।
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="cashierMaxDiscountPct">
                      ক্যাশিয়ারের সর্বোচ্চ ছাড় (%)
                    </Label>
                    <Input
                      id="cashierMaxDiscountPct"
                      inputMode="decimal"
                      value={cashierMaxDiscountPct}
                      onChange={(e) => setCashierMaxDiscountPct(e.target.value)}
                      disabled={isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                      মোট বিলের কত শতাংশ পর্যন্ত ক্যাশিয়ার ছাড় দিতে পারবেন (০–১০০)।
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="cashierExpenseLimit">
                      ক্যাশিয়ারের দৈনিক খরচ সীমা (৳)
                    </Label>
                    <Input
                      id="cashierExpenseLimit"
                      inputMode="decimal"
                      value={cashierExpenseLimit}
                      onChange={(e) => setCashierExpenseLimit(e.target.value)}
                      disabled={isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                      ক্যাশিয়ার ক্যাশ থেকে ছোট খরচ (নাস্তা, পরিবহন) এন্ট্রির সর্বোচ্চ
                      দৈনিক সীমা।
                    </p>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>POS-এ ডিফল্ট বিক্রয় ইউনিট আচরণ</Label>
                  <Select
                    value={defaultSaleUnitMode}
                    onValueChange={(v) =>
                      setDefaultSaleUnitMode(
                        v === "BASE_UNIT" ? "BASE_UNIT" : "PRODUCT_DEFAULT",
                      )
                    }
                    disabled={isPending}
                  >
                    <SelectTrigger>
                      {defaultSaleUnitMode === "BASE_UNIT"
                        ? "সবসময় প্রোডাক্টের বেস ইউনিট (যেমন: গজ / পিস)"
                        : "প্রোডাক্টের নির্ধারিত ডিফল্ট বিক্রয় ইউনিট"}
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="PRODUCT_DEFAULT">
                        প্রোডাক্টের নির্ধারিত ডিফল্ট বিক্রয় ইউনিট
                      </SelectItem>
                      <SelectItem value="BASE_UNIT">
                        সবসময় প্রোডাক্টের বেস ইউনিট (যেমন: গজ / পিস)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 4: Accounting */}
          <TabsContent value="accounting">
            <Card>
              <CardHeader>
                <CardTitle>হিসাব ও স্টক সতর্কতা</CardTitle>
                <CardDescription>
                  অর্থবছর শুরুর মাস ও নতুন প্রোডাক্টের ডিফল্ট কম-স্টক সীমা
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>অর্থবছর শুরুর মাস (Fiscal Year Start)</Label>
                    <Select
                      value={String(fiscalYearStartMonth)}
                      onValueChange={(v) =>
                        setFiscalYearStartMonth(Number(v) || 1)
                      }
                      disabled={isPending}
                    >
                      <SelectTrigger>{selectedMonthLabel}</SelectTrigger>
                      <SelectContent>
                        {MONTHS_BN.map((m) => (
                          <SelectItem key={m.value} value={String(m.value)}>
                            {m.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-xs text-muted-foreground">
                      বার্ষিক রিপোর্টে এই মাস থেকে পরবর্তী ১২ মাসের হিসাব দেখানো হবে
                      (ডিফল্ট: জানুয়ারি)।
                    </p>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="defaultLowStock">
                      ডিফল্ট কম-স্টক সতর্কতা (বেস ইউনিটে)
                    </Label>
                    <Input
                      id="defaultLowStock"
                      inputMode="decimal"
                      value={defaultLowStock}
                      onChange={(e) => setDefaultLowStock(e.target.value)}
                      disabled={isPending}
                    />
                    <p className="text-xs text-muted-foreground">
                      নতুন প্রোডাক্ট তৈরির সময় ন্যূনতম স্টক ঘরে এই মান পূর্বনির্ধারিত
                      থাকবে।
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Tab 5: Units Link */}
          <TabsContent value="units">
            <Card>
              <CardHeader>
                <CardTitle>ইউনিট ম্যানেজমেন্ট</CardTitle>
                <CardDescription>
                  স্ট্যান্ডার্ড ইউনিট (গজ, মিটার, ফুট, পিস, কেজি) এবং প্যাক ইউনিট
                  (কয়েল, বক্স, রোল, ডজন) পরিচালনা করুন।
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-muted-foreground">
                  প্রোডাক্টে ব্যবহৃত কোনো ইউনিট মুছে ফেলা যায় না — নতুন ইউনিট যোগ বা
                  নাম সংশোধন করতে ইউনিট পেজে যান।
                </p>
                <LinkButton href="/settings/units">
                  ইউনিট পেজে যান
                  <ArrowRight className="ml-1.5 size-4" />
                </LinkButton>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        <div className="flex justify-end">
          <Button type="submit" disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                সংরক্ষণ হচ্ছে...
              </>
            ) : (
              <>
                <Save className="mr-2 size-4" />
                পরিবর্তন সংরক্ষণ করুন
              </>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}
