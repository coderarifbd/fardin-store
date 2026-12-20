import { Suspense } from "react";
import Link from "next/link";
import { ArrowRight, Ruler, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { requirePageRole } from "@/lib/auth-helpers";

async function SettingsContent() {
  await requirePageRole("OWNER");

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">সেটিংস</h1>
        <p className="text-sm text-muted-foreground">দোকান ও সিস্টেম সেটিংস</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Ruler className="size-5" />
            </div>
            <div>
              <CardTitle className="text-lg">ইউনিট ম্যানেজমেন্ট</CardTitle>
              <CardDescription>
                মিটার, ফুট, গজ, পিস, কয়েল, বক্স ইত্যাদি ইউনিট পরিচালনা করুন
              </CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <Button render={<Link href="/settings/units" />}>
              ইউনিট দেখুন
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
              <Settings className="size-5" />
            </div>
            <div>
              <CardTitle className="text-lg">দোকানের তথ্য ও বিল সেটিংস</CardTitle>
              <CardDescription>Shop Profile & Invoice Settings</CardDescription>
            </div>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">শীঘ্রই আসছে</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="h-40 animate-pulse rounded-xl border bg-card" />
      }
    >
      <SettingsContent />
    </Suspense>
  );
}
