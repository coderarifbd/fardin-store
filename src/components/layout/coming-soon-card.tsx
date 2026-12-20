import { Clock } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

interface ComingSoonCardProps {
  title: string;
  subtitle?: string;
}

export function ComingSoonCard({ title, subtitle }: ComingSoonCardProps) {
  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader className="flex flex-row items-center gap-3">
        <div className="flex size-10 items-center justify-center rounded-lg bg-muted text-muted-foreground">
          <Clock className="size-5" />
        </div>
        <div>
          <CardTitle className="text-xl">{title}</CardTitle>
          {subtitle && <CardDescription>{subtitle}</CardDescription>}
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">শীঘ্রই আসছে</p>
      </CardContent>
    </Card>
  );
}
