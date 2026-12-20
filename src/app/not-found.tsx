import { FileQuestion, Home } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { LinkButton } from "@/components/ui/link-button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <Card className="w-full max-w-md text-center">
        <CardHeader className="space-y-2">
          <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-muted text-muted-foreground">
            <FileQuestion className="size-7" />
          </div>
          <CardTitle className="text-2xl font-bold">
            ৪০৪ — পেজটি পাওয়া যায়নি
          </CardTitle>
          <CardDescription>
            আপনি যে ঠিকানায় যেতে চাইছেন সেটি পাওয়া যায়নি অথবা সরানো হয়েছে।
          </CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center">
          <LinkButton href="/">
            <Home className="mr-2 size-4" />
            ড্যাশবোর্ডে ফিরে যান
          </LinkButton>
        </CardContent>
      </Card>
    </main>
  );
}
