import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default function ForbiddenPage() {
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader className="flex flex-row items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive">
          <ShieldAlert className="size-5" />
        </div>
        <div>
          <CardTitle className="text-xl">অনুমতি নেই</CardTitle>
          <CardDescription>Access Denied</CardDescription>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          এই পেজটি দেখার অনুমতি আপনার নেই।
        </p>
        <Button render={<Link href="/" />}>ড্যাশবোর্ডে ফিরে যান</Button>
      </CardContent>
    </Card>
  );
}
