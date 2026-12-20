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

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("App error:", error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="space-y-2">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-destructive/10 text-destructive">
            <AlertTriangle className="size-7" />
          </div>
          <CardTitle className="text-xl font-bold">
            দুঃখিত, একটি সমস্যা হয়েছে
          </CardTitle>
          <CardDescription>
            পেজটি লোড করার সময় অপ্রত্যাশিত ত্রুটি ঘটেছে। অনুগ্রহ করে আবার
            চেষ্টা করুন।
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap justify-center gap-2">
          <Button type="button" onClick={reset}>
            <RotateCcw className="mr-2 size-4" />
            আবার চেষ্টা করুন
          </Button>
          <LinkButton href="/" variant="outline">
            <Home className="mr-2 size-4" />
            ড্যাশবোর্ড
          </LinkButton>
        </CardContent>
      </Card>
    </main>
  );
}
