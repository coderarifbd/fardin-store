"use client";

import { History } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateBn } from "@/lib/dates";
import { formatBDTBn, toBanglaDigits } from "@/lib/money";
import type { RevisionHistoryEntry } from "@/lib/revision-utils";

interface RevisionHistoryCardProps {
  revisions: RevisionHistoryEntry[];
}

export function RevisionHistoryCard({ revisions }: RevisionHistoryCardProps) {
  if (revisions.length === 0) return null;

  return (
    <Card className="print:hidden">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-base">
          <History className="size-4 text-muted-foreground" />
          সংশোধনের ইতিহাস ({toBanglaDigits(String(revisions.length))})
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {revisions.map((rev) => (
          <div
            key={rev.id}
            className="rounded-lg border bg-muted/20 p-3 text-sm space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-xs">
                  সংস্করণ {toBanglaDigits(String(rev.version))}
                </Badge>
                <span className="font-medium">{rev.editedByName}</span>
                <span className="text-xs text-muted-foreground">
                  • {formatDateBn(rev.editedAt, { withTime: true })}
                </span>
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                পূর্বের মোট: {formatBDTBn(rev.snapshot.total)}
              </span>
            </div>

            <p className="text-xs text-foreground">
              <span className="font-medium text-muted-foreground">কারণ: </span>
              {rev.reason}
            </p>

            {Array.isArray(rev.snapshot.changes) &&
              rev.snapshot.changes.length > 0 && (
                <ul className="list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
                  {rev.snapshot.changes.map((c, idx) => (
                    <li key={idx}>{c}</li>
                  ))}
                </ul>
              )}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
