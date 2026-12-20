"use client";

import { useEffect } from "react";
import { AlertTriangle, Home, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Dashboard error:", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="space-y-2">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="size-6" />
          </div>
          <CardTitle className="text-lg font-bold">
            তথ্য লোড করতে সমস্যা হয়েছে
          </CardTitle>
          <CardDescription>
            {error.message ||
              "নেটওয়ার্ক বা সার্ভার সমস্যার কারণে পেজটি দেখানো যায়নি।"}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap justify-center gap-2">
          <Button type="button" size="sm" onClick={reset}>
            <RotateCcw className="mr-1.5 size-4" />
            পুনরায় লোড করুন
          </Button>
          <LinkButton href="/" variant="outline" size="sm">
            <Home className="mr-1.5 size-4" />
            হোম পেজ
          </LinkButton>
        </CardContent>
      </Card>
    </div>
  );
}
