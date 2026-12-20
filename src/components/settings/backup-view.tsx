"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cloud,
  DatabaseBackup,
  Download,
  Loader2,
  ShieldAlert,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { restoreBackupAction } from "@/actions/backup";
import { Badge } from "@/components/ui/badge";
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
import { toBanglaDigits } from "@/lib/money";
import type { BackupDatabaseSummary } from "@/lib/services/backup";

interface BackupViewProps {
  summary: BackupDatabaseSummary;
}

export function BackupView({ summary }: BackupViewProps) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [isRestoring, startRestore] = useTransition();

  const handleRestore = (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      toast.error("অনুগ্রহ করে একটি ব্যাকআপ .zip ফাইল নির্বাচন করুন");
      return;
    }
    if (confirmation.trim() !== "RESTORE") {
      toast.error('নিশ্চিত করতে ঠিক "RESTORE" লিখুন');
      return;
    }

    const fd = new FormData();
    fd.set("file", file);
    fd.set("confirmation", confirmation.trim());

    startRestore(async () => {
      const res = await restoreBackupAction(fd);
      if (!res.success || !res.result) {
        toast.error(res.error ?? "রিস্টোর ব্যর্থ হয়েছে");
        return;
      }
      toast.success(
        `রিস্টোর সম্পন্ন হয়েছে! মোট ${toBanglaDigits(String(res.result.totalRowsRestored))} টি রেকর্ড পুনরুদ্ধার হয়েছে।`,
      );
      setFile(null);
      setConfirmation("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <LinkButton href="/settings" variant="ghost" size="sm">
          <ArrowLeft className="mr-1 size-4" />
          সেটিংস
        </LinkButton>
        <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
          <DatabaseBackup className="size-6 text-primary" />
          ব্যাকআপ ও জরুরি রিস্টোর
        </h1>
        <p className="text-sm text-muted-foreground">
          সম্পূর্ণ ডেটাবেসের JSON ব্যাকআপ ZIP আকারে ডাউনলোড এবং জরুরি প্রয়োজনে
          রিস্টোর করুন
        </p>
      </div>

      {/* Neon + Google Drive Best-Practice Note */}
      <Card className="border-sky-300 bg-sky-50/70 dark:border-sky-900 dark:bg-sky-950/30">
        <CardContent className="flex items-start gap-3 py-4">
          <Cloud className="mt-0.5 size-5 shrink-0 text-sky-600 dark:text-sky-400" />
          <div className="space-y-1 text-sm">
            <p className="font-semibold text-sky-900 dark:text-sky-200">
              নিরাপত্তা পরামর্শ (Neon ও Google Drive ব্যাকআপ)
            </p>
            <p className="text-sky-800 dark:text-sky-300">
              Neon ডেটাবেস স্বয়ংক্রিয়ভাবে পয়েন্ট-ইন-টাইম রিস্টোর ইতিহাস
              সংরক্ষণ করে। তবুও অতিরিক্ত নিরাপত্তার জন্য প্রতি সপ্তাহে অন্তত
              একবার এখান থেকে ব্যাকআপ ডাউনলোড করে আপনার{" "}
              <strong>Google Drive</strong>-এ সংরক্ষণ করে রাখুন।
            </p>
            <p className="text-xs text-sky-700 dark:text-sky-400">
              সার্ভার/পিসি থেকে কমান্ড লাইনে ব্যাকআপ নিতে:{" "}
              <code className="rounded bg-sky-100 px-1.5 py-0.5 tabular-nums dark:bg-sky-900">
                npx tsx scripts/backup.ts
              </code>
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Download Backup */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg">
            <Download className="size-5 text-primary" />
            ব্যাকআপ ডাউনলোড
          </CardTitle>
          <CardDescription>
            সব টেবিলের JSON ফাইল এবং manifest.json (তারিখ, অ্যাপ ভার্সন, সারি
            সংখ্যা) একটি .zip ফাইলে ডাউনলোড হবে। নিরাপত্তার কারণে কোনো ইউজারের
            পাসওয়ার্ড হ্যাশ (passwordHash) ব্যাকআপে অন্তর্ভুক্ত থাকে না।
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-md border p-2.5">
              <div className="text-muted-foreground">প্রোডাক্ট</div>
              <div className="text-base font-bold">
                {toBanglaDigits(String(summary.counts.products))}
              </div>
            </div>
            <div className="rounded-md border p-2.5">
              <div className="text-muted-foreground">বিক্রয় মেমো</div>
              <div className="text-base font-bold">
                {toBanglaDigits(String(summary.counts.sales))}
              </div>
            </div>
            <div className="rounded-md border p-2.5">
              <div className="text-muted-foreground">ক্রয় ইনভয়েস</div>
              <div className="text-base font-bold">
                {toBanglaDigits(String(summary.counts.purchases))}
              </div>
            </div>
            <div className="rounded-md border p-2.5">
              <div className="text-muted-foreground">লেনদেন</div>
              <div className="text-base font-bold">
                {toBanglaDigits(String(summary.counts.transactions))}
              </div>
            </div>
          </div>

          <a
            href="/api/backup/download"
            download
            className="inline-flex items-center justify-center gap-2 rounded-md bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground shadow-xs hover:bg-primary/90"
          >
            <Download className="size-4" />
            ব্যাকআপ ডাউনলোড (.zip)
          </a>
        </CardContent>
      </Card>

      {/* Emergency Restore */}
      <Card className="border-amber-300/80 dark:border-amber-900">
        <CardHeader>
          <div className="flex items-center justify-between gap-2">
            <CardTitle className="flex items-center gap-2 text-lg text-amber-800 dark:text-amber-300">
              <ShieldAlert className="size-5" />
              ব্যাকআপ থেকে রিস্টোর (জরুরি টুল)
            </CardTitle>
            <Badge
              variant={summary.isEmptyForRestore ? "default" : "secondary"}
            >
              {summary.isEmptyForRestore
                ? "ডেটাবেস খালি — রিস্টোর সম্ভব"
                : "ডেটাবেসে ডেটা আছে — রিস্টোর লক করা"}
            </Badge>
          </div>
          <CardDescription>
            এটি একটি জরুরি পুনরুদ্ধার টুল। চলমান ডেটা নষ্ট হওয়া ঠেকাতে
            রিস্টোর শুধুমাত্র একটি সম্পূর্ণ খালি (Empty) ডেটাবেসে কাজ করে।
            রিস্টোরের পর অন্যান্য ইউজারদের পাসওয়ার্ড ইউজার পেজ থেকে রিসেট করে
            সক্রিয় করতে হবে।
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!summary.isEmptyForRestore ? (
            <div className="flex items-start gap-2.5 rounded-lg border border-amber-300 bg-amber-50/70 p-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <p>
                বর্তমান ডেটাবেসে ইতিমধ্যে ব্যবসায়িক ডেটা রয়েছে। তাই এখান থেকে
                রিস্টোর করা নিরাপদভাবে বন্ধ রাখা হয়েছে। নতুন খালি ডেটাবেস সেটআপ
                করে রিস্টোর করুন, অথবা Neon কনসোল থেকে পয়েন্ট-ইন-টাইম রিস্টোর
                ব্যবহার করুন।
              </p>
            </div>
          ) : (
            <form onSubmit={handleRestore} className="space-y-4">
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-4" />
                ডেটাবেস খালি আছে — ব্যাকআপ .zip আপলোড করে রিস্টোর করতে পারবেন।
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="backup-zip">ব্যাকআপ ফাইল (.zip)</Label>
                <div>
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm hover:bg-muted">
                    <Upload className="size-4" />
                    {file ? file.name : ".zip ফাইল নির্বাচন করুন"}
                    <input
                      id="backup-zip"
                      type="file"
                      accept=".zip,application/zip"
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      disabled={isRestoring}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="max-w-xs space-y-1.5">
                <Label htmlFor="restore-confirm">
                  নিশ্চিত করতে <span className="tabular-nums font-bold">RESTORE</span>{" "}
                  লিখুন
                </Label>
                <Input
                  id="restore-confirm"
                  value={confirmation}
                  onChange={(e) => setConfirmation(e.target.value)}
                  placeholder="RESTORE"
                  disabled={isRestoring}
                  className="tabular-nums"
                />
              </div>

              <Button
                type="submit"
                variant="destructive"
                disabled={
                  !file || confirmation.trim() !== "RESTORE" || isRestoring
                }
              >
                {isRestoring ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    রিস্টোর হচ্ছে...
                  </>
                ) : (
                  "ব্যাকআপ থেকে রিস্টোর করুন"
                )}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
