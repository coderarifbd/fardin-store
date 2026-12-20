"use client";

import { useState, useTransition } from "react";
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { commitImportAction, previewImportAction } from "@/actions/import";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type {
  ImportCommitResult,
  ImportEntityType,
  ImportPreviewResult,
} from "@/lib/services/import";

const TYPE_META: Record<
  ImportEntityType,
  { label: string; description: string }
> = {
  products: {
    label: "প্রোডাক্ট ও শুরুর স্টক",
    description:
      "SKU, নাম, ক্যাটাগরি, ব্র্যান্ড, বেস ও অতিরিক্ত ইউনিট (সর্বোচ্চ ৩টি অতিরিক্ত ইউনিট), দাম এবং শুরুর স্টক একসাথে আপলোড করুন। অনুপস্থিত ক্যাটাগরি/ব্র্যান্ড স্বয়ংক্রিয় তৈরি হবে।",
  },
  customers: {
    label: "কাস্টমার ও বাকি",
    description:
      "নাম, ফোন নম্বর, ঠিকানা এবং শুরুর বাকি আপলোড করুন। একই ফোন নম্বর পুনরায় আপলোড করলে শুধু তথ্য আপডেট হবে, শুরুর বাকি ডুপ্লিকেট হবে না।",
  },
  suppliers: {
    label: "সাপ্লায়ার ও দেনা",
    description:
      "সাপ্লায়ারের নাম, ফোন নম্বর, ঠিকানা এবং শুরুর দেনা আপলোড করুন। একই সাপ্লায়ার পুনরায় আপলোড করলে শুরুর দেনা ডুপ্লিকেট হবে না।",
  },
};

export function BulkImportView() {
  const [type, setType] = useState<ImportEntityType>("products");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [commitResult, setCommitResult] = useState<ImportCommitResult | null>(
    null,
  );
  const [isPreviewing, startPreview] = useTransition();
  const [isCommitting, startCommit] = useTransition();

  const handleTypeChange = (next: string) => {
    const t = next as ImportEntityType;
    setType(t);
    setFile(null);
    setPreview(null);
    setCommitResult(null);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0] ?? null;
    setFile(selected);
    setPreview(null);
    setCommitResult(null);
  };

  const handlePreview = () => {
    if (!file) {
      toast.error("অনুগ্রহ করে আগে একটি .xlsx ফাইল নির্বাচন করুন");
      return;
    }
    const fd = new FormData();
    fd.set("type", type);
    fd.set("file", file);

    startPreview(async () => {
      const res = await previewImportAction(fd);
      if (!res.success || !res.preview) {
        toast.error(res.error ?? "ফাইল পড়া যায়নি");
        return;
      }
      setPreview(res.preview);
      setCommitResult(null);
      if (res.preview.errorRows > 0) {
        toast.error(
          `${toBanglaDigits(String(res.preview.errorRows))} টি সারিতে ত্রুটি পাওয়া গেছে`,
        );
      } else if (res.preview.totalRows === 0) {
        toast.warning("ফাইলে কোনো ডেটা সারি পাওয়া যায়নি");
      } else {
        toast.success(
          `সব ${toBanglaDigits(String(res.preview.totalRows))} টি সারি বৈধ — এখন ইমপোর্ট করতে পারবেন`,
        );
      }
    });
  };

  const handleCommit = () => {
    if (!file || !preview || preview.errorRows > 0 || preview.totalRows === 0) {
      return;
    }
    const fd = new FormData();
    fd.set("type", type);
    fd.set("file", file);

    startCommit(async () => {
      const res = await commitImportAction(fd);
      if (!res.success || !res.result) {
        toast.error(res.error ?? "ইমপোর্ট ব্যর্থ হয়েছে");
        return;
      }
      setCommitResult(res.result);
      toast.success(
        `ইমপোর্ট সফল! নতুন: ${toBanglaDigits(String(res.result.createdCount))}, আপডেট: ${toBanglaDigits(String(res.result.updatedCount))}, অপরিবর্তিত: ${toBanglaDigits(String(res.result.unchangedCount))}`,
      );
    });
  };

  const meta = TYPE_META[type];

  return (
    <div className="space-y-4">
      <div>
        <LinkButton href="/settings" variant="ghost" size="sm">
          <ArrowLeft className="mr-1 size-4" />
          সেটিংস
        </LinkButton>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <FileSpreadsheet className="size-6 text-primary" />
          বাল্ক ইমপোর্ট (Excel)
        </h1>
        <p className="text-sm text-muted-foreground">
          বাংলা হেডারযুক্ত Excel (.xlsx) টেমপ্লেট ডাউনলোড করে একসাথে প্রোডাক্ট,
          কাস্টমার বা সাপ্লায়ার ইমপোর্ট করুন
        </p>
      </div>

      <Tabs value={type} onValueChange={handleTypeChange}>
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="products">প্রোডাক্ট</TabsTrigger>
          <TabsTrigger value="customers">কাস্টমার ও বাকি</TabsTrigger>
          <TabsTrigger value="suppliers">সাপ্লায়ার ও দেনা</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{meta.label}</CardTitle>
          <CardDescription>{meta.description}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={`/api/import/template?type=${type}`}
                download
                className="inline-flex items-center justify-center gap-2 rounded-md border px-4 py-2 text-sm font-medium hover:bg-muted"
              >
                <Download className="size-4 text-primary" />
                বাংলা টেমপ্লেট ডাউনলোড (.xlsx)
              </a>

              <a
                href={`/api/export/${type}?scope=all`}
                download
                className="inline-flex items-center justify-center gap-2 rounded-md border bg-secondary/40 px-4 py-2 text-sm font-medium hover:bg-secondary"
              >
                <FileSpreadsheet className="size-4 text-emerald-700 dark:text-emerald-400" />
                বর্তমান ডেটা এক্সপোর্ট (.xlsx)
              </a>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                <Upload className="size-4" />
                {file ? file.name : ".xlsx ফাইল নির্বাচন করুন"}
                <input
                  type="file"
                  accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              <Button
                type="button"
                onClick={handlePreview}
                disabled={!file || isPreviewing || isCommitting}
              >
                {isPreviewing ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    যাচাই হচ্ছে...
                  </>
                ) : (
                  "প্রিভিউ ও যাচাই করুন"
                )}
              </Button>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            নিয়ম: একটি সারিতেও ত্রুটি থাকলে পুরো ফাইল ইমপোর্ট ব্লক হবে। একই
            SKU বা ফোন নম্বর পুনরায় আপলোড করলে তথ্য আপডেট হবে কিন্তু শুরুর
            স্টক বা বাকি কখনো ডুপ্লিকেট হবে না।
          </p>
        </CardContent>
      </Card>

      {/* Commit Success Banner */}
      {commitResult && (
        <Card className="border-emerald-300 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30">
          <CardContent className="flex items-start gap-3 py-4">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-600" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-emerald-900 dark:text-emerald-200">
                ইমপোর্ট সফলভাবে সম্পন্ন হয়েছে!
              </p>
              <p className="text-emerald-800 dark:text-emerald-300">
                নতুন যোগ হয়েছে:{" "}
                <strong>{toBanglaDigits(String(commitResult.createdCount))}</strong>{" "}
                টি • আপডেট হয়েছে:{" "}
                <strong>{toBanglaDigits(String(commitResult.updatedCount))}</strong>{" "}
                টি • অপরিবর্তিত:{" "}
                <strong>
                  {toBanglaDigits(String(commitResult.unchangedCount))}
                </strong>{" "}
                টি
                {commitResult.type === "products" && (
                  <>
                    {" "}
                    • শুরুর স্টক এন্ট্রি:{" "}
                    <strong>
                      {toBanglaDigits(String(commitResult.openingStockCount))}
                    </strong>{" "}
                    টি
                  </>
                )}
              </p>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Preview Table */}
      {preview && (
        <Card>
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">প্রিভিউ ফলাফল</CardTitle>
              <CardDescription>
                মোট সারি: {toBanglaDigits(String(preview.totalRows))} • বৈধ:{" "}
                {toBanglaDigits(String(preview.validRows))} • ত্রুটি:{" "}
                {toBanglaDigits(String(preview.errorRows))}
              </CardDescription>
            </div>
            <Button
              type="button"
              onClick={handleCommit}
              disabled={
                preview.errorRows > 0 ||
                preview.totalRows === 0 ||
                isCommitting
              }
            >
              {isCommitting ? (
                <>
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  ইমপোর্ট হচ্ছে...
                </>
              ) : (
                "ইমপোর্ট নিশ্চিত করুন"
              )}
            </Button>
          </CardHeader>

          <CardContent>
            {preview.type === "products" && (
              <div className="mb-4 rounded-lg border border-sky-300 bg-sky-50/70 p-3 text-xs text-sky-900 dark:border-sky-900 dark:bg-sky-950/30 dark:text-sky-200">
                <strong>গুরুত্বপূর্ণ নিয়ম:</strong> নতুন পণ্যের জন্য SKU ঘর খালি
                রাখুন (সেভ করার পর স্বয়ংক্রিয়ভাবে P-0001, P-0002... তৈরি হবে)।
                এক্সপোর্ট করা ফাইল এডিট করে পুনরায় ইমপোর্ট করলে বিদ্যমান SKU
                অনুযায়ী পণ্যের তথ্য ও দাম আপডেট হবে, কিন্তু{" "}
                <strong>স্টক কখনো পরিবর্তন হবে না</strong> (স্টক শুধু ক্রয়,
                বিক্রয় বা সমন্বয়ের মাধ্যমে পরিবর্তিত হয়)।
              </div>
            )}

            {preview.errorRows > 0 && (
              <div className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">
                <AlertCircle className="mt-0.5 size-4 shrink-0" />
                <p>
                  {toBanglaDigits(String(preview.errorRows))} টি সারিতে ত্রুটি
                  আছে। Excel ফাইলে নিচের ত্রুটিগুলো সংশোধন করে পুনরায় আপলোড
                  করুন।
                </p>
              </div>
            )}

            <div className="overflow-x-auto">
              {preview.type === "products" && preview.productRows && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>সারি</TableHead>
                      <TableHead>ধরন</TableHead>
                      <TableHead>SKU</TableHead>
                      <TableHead>নাম</TableHead>
                      <TableHead>ক্যাটাগরি / ব্র্যান্ড</TableHead>
                      <TableHead>ইউনিট</TableHead>
                      <TableHead>শুরুর স্টক</TableHead>
                      <TableHead>অবস্থা / ত্রুটি</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.productRows.map((r) => (
                      <TableRow
                        key={r.rowNumber}
                        className={
                          r.errors.length > 0
                            ? "bg-destructive/5"
                            : undefined
                        }
                      >
                        <TableCell>
                          {toBanglaDigits(String(r.rowNumber))}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              r.mode === "CREATE" ? "default" : "secondary"
                            }
                          >
                            {r.mode === "CREATE" ? "নতুন" : "আপডেট"}
                          </Badge>
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {r.sku || "—"}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">
                            {r.nameBn || r.name || "—"}
                          </div>
                          {r.nameBn && (
                            <div className="text-xs text-muted-foreground">
                              {r.name}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.categoryName || "—"}
                          {r.brandName ? ` / ${r.brandName}` : ""}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.unitsSummary || "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.openingSummary}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.errors.length === 0 ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500 text-emerald-700"
                            >
                              সঠিক
                            </Badge>
                          ) : (
                            <ul className="list-disc space-y-0.5 pl-4 text-destructive">
                              {r.errors.map((err, i) => (
                                <li key={i}>{err}</li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}

              {preview.type !== "products" && preview.partyRows && (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>সারি</TableHead>
                      <TableHead>ধরন</TableHead>
                      <TableHead>নাম</TableHead>
                      <TableHead>ফোন</TableHead>
                      <TableHead>ঠিকানা</TableHead>
                      <TableHead className="text-right">
                        {preview.type === "customers"
                          ? "শুরুর বাকি"
                          : "শুরুর দেনা"}
                      </TableHead>
                      <TableHead>অবস্থা / ত্রুটি</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {preview.partyRows.map((r) => (
                      <TableRow
                        key={r.rowNumber}
                        className={
                          r.errors.length > 0
                            ? "bg-destructive/5"
                            : undefined
                        }
                      >
                        <TableCell>
                          {toBanglaDigits(String(r.rowNumber))}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              r.mode === "CREATE" ? "default" : "secondary"
                            }
                          >
                            {r.mode === "CREATE" ? "নতুন" : "আপডেট"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium">
                          {r.name || "—"}
                        </TableCell>
                        <TableCell className="tabular-nums text-xs">
                          {r.phone ?? "—"}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.address ?? "—"}
                        </TableCell>
                        <TableCell className="text-right tabular-nums text-xs">
                          {r.mode === "UPDATE"
                            ? "অপরিবর্তিত"
                            : formatBDTBn(r.openingBalance)}
                        </TableCell>
                        <TableCell className="text-xs">
                          {r.errors.length === 0 ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500 text-emerald-700"
                            >
                              সঠিক
                            </Badge>
                          ) : (
                            <ul className="list-disc space-y-0.5 pl-4 text-destructive">
                              {r.errors.map((err, i) => (
                                <li key={i}>{err}</li>
                              ))}
                            </ul>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
