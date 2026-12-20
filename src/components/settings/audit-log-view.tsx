"use client";

import { Fragment, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Filter,
  History,
  RotateCcw,
} from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateBn } from "@/lib/dates";
import { toBanglaDigits } from "@/lib/money";
import type {
  AuditFilterOptions,
  AuditLogListResult,
} from "@/lib/services/audit";

interface AuditLogViewProps {
  result: AuditLogListResult;
  options: AuditFilterOptions;
  filters: {
    userId: string;
    action: string;
    entity: string;
    from: string;
    to: string;
  };
}

function formatVal(val: unknown): string {
  if (val === undefined) return "—";
  if (val === null) return "null";
  if (typeof val === "boolean") return val ? "হ্যাঁ (true)" : "না (false)";
  if (typeof val === "string" || typeof val === "number") return String(val);
  try {
    return JSON.stringify(val);
  } catch {
    return String(val);
  }
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function AuditDiffPanel({
  before,
  after,
}: {
  before: unknown;
  after: unknown;
}) {
  const beforeObj = isPlainObject(before) ? before : null;
  const afterObj = isPlainObject(after) ? after : null;

  if (!beforeObj && !afterObj) {
    return (
      <p className="text-xs text-muted-foreground">
        কোনো বিস্তারিত ডেটা সংরক্ষিত নেই।
      </p>
    );
  }

  const keys = Array.from(
    new Set([
      ...(beforeObj ? Object.keys(beforeObj) : []),
      ...(afterObj ? Object.keys(afterObj) : []),
    ]),
  );

  return (
    <div className="overflow-x-auto rounded-md border bg-background">
      <table className="w-full text-xs">
        <thead>
          <tr className="border-b bg-muted/50 text-left">
            <th className="px-3 py-1.5 font-medium">ফিল্ড (Field)</th>
            <th className="px-3 py-1.5 font-medium">আগে (Before)</th>
            <th className="px-3 py-1.5 font-medium">পরে (After)</th>
          </tr>
        </thead>
        <tbody>
          {keys.map((k) => {
            const bStr = formatVal(beforeObj?.[k]);
            const aStr = formatVal(afterObj?.[k]);
            const changed = bStr !== aStr;
            return (
              <tr
                key={k}
                className={
                  changed
                    ? "border-b bg-amber-50/60 dark:bg-amber-950/20"
                    : "border-b"
                }
              >
                <td className="px-3 py-1.5 tabular-nums font-medium">{k}</td>
                <td className="max-w-xs px-3 py-1.5 break-all text-muted-foreground">
                  {bStr}
                </td>
                <td
                  className={
                    changed
                      ? "max-w-xs px-3 py-1.5 font-medium break-all text-foreground"
                      : "max-w-xs px-3 py-1.5 break-all text-muted-foreground"
                  }
                >
                  {aStr}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function AuditLogView({ result, options, filters }: AuditLogViewProps) {
  const router = useRouter();
  const [userId, setUserId] = useState(filters.userId);
  const [action, setAction] = useState(filters.action);
  const [entity, setEntity] = useState(filters.entity);
  const [from, setFrom] = useState(filters.from);
  const [to, setTo] = useState(filters.to);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const navigateWith = (next: {
    userId?: string;
    action?: string;
    entity?: string;
    from?: string;
    to?: string;
    page?: number;
  }) => {
    const sp = new URLSearchParams();
    const u = next.userId ?? userId;
    const a = next.action ?? action;
    const e = next.entity ?? entity;
    const f = next.from ?? from;
    const t = next.to ?? to;
    const p = next.page ?? 1;

    if (u) sp.set("userId", u);
    if (a) sp.set("action", a);
    if (e) sp.set("entity", e);
    if (f) sp.set("from", f);
    if (t) sp.set("to", t);
    if (p > 1) sp.set("page", String(p));

    const qs = sp.toString();
    router.push(qs ? `/settings/audit?${qs}` : "/settings/audit");
  };

  const handleReset = () => {
    setUserId("");
    setAction("");
    setEntity("");
    setFrom("");
    setTo("");
    router.push("/settings/audit");
  };

  const selectedUserLabel = userId
    ? (options.users.find((u) => u.id === userId)?.name ?? "সব ইউজার")
    : "সব ইউজার";

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <LinkButton href="/settings" variant="ghost" size="sm">
              <ArrowLeft className="mr-1 size-4" />
              সেটিংস
            </LinkButton>
          </div>
          <h1 className="mt-1 flex items-center gap-2 text-2xl font-bold tracking-tight">
            <History className="size-6 text-primary" />
            অডিট লগ
          </h1>
          <p className="text-sm text-muted-foreground">
            সিস্টেমের সব তৈরি, পরিবর্তন, বাতিল ও ব্যাকআপ কাজের বিস্তারিত রেকর্ড
          </p>
        </div>
        <Badge variant="secondary" className="w-fit text-sm">
          মোট রেকর্ড: {toBanglaDigits(String(result.totalCount))} টি
        </Badge>
      </div>

      {/* Filters */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Filter className="size-4" />
            ফিল্টার
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            <div className="space-y-1">
              <Label className="text-xs">ইউজার</Label>
              <Select
                value={userId || "__ALL__"}
                onValueChange={(v) => setUserId(v === "__ALL__" ? "" : (v ?? ""))}
              >
                <SelectTrigger>{selectedUserLabel}</SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব ইউজার</SelectItem>
                  {options.users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">অ্যাকশন</Label>
              <Select
                value={action || "__ALL__"}
                onValueChange={(v) => setAction(v === "__ALL__" ? "" : (v ?? ""))}
              >
                <SelectTrigger>{action || "সব অ্যাকশন"}</SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব অ্যাকশন</SelectItem>
                  {options.actions.map((a) => (
                    <SelectItem key={a} value={a}>
                      {a}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">এনটিটি</Label>
              <Select
                value={entity || "__ALL__"}
                onValueChange={(v) => setEntity(v === "__ALL__" ? "" : (v ?? ""))}
              >
                <SelectTrigger>{entity || "সব এনটিটি"}</SelectTrigger>
                <SelectContent>
                  <SelectItem value="__ALL__">সব এনটিটি</SelectItem>
                  {options.entities.map((e) => (
                    <SelectItem key={e} value={e}>
                      {e}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="audit-from" className="text-xs">
                শুরুর তারিখ
              </Label>
              <Input
                id="audit-from"
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="audit-to" className="text-xs">
                শেষ তারিখ
              </Label>
              <Input
                id="audit-to"
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-2">
              <Button
                type="button"
                className="flex-1"
                onClick={() => navigateWith({ page: 1 })}
              >
                খুঁজুন
              </Button>
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={handleReset}
                title="রিসেট"
              >
                <RotateCcw className="size-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">অডিট তালিকা</CardTitle>
          <CardDescription className="text-xs">
            যেকোনো সারিতে ক্লিক করলে আগে ও পরের পরিবর্তন (Diff) দেখা যাবে
          </CardDescription>
        </CardHeader>
        <CardContent>
          {result.items.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              কোনো অডিট রেকর্ড পাওয়া যায়নি।
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-8" />
                    <TableHead>তারিখ ও সময়</TableHead>
                    <TableHead>ইউজার</TableHead>
                    <TableHead>অ্যাকশন</TableHead>
                    <TableHead>এনটিটি</TableHead>
                    <TableHead>আইডি</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.items.map((row) => {
                    const isOpen = expandedId === row.id;
                    return (
                      <Fragment key={row.id}>
                        <TableRow
                          className="cursor-pointer hover:bg-muted/50"
                          onClick={() =>
                            setExpandedId(isOpen ? null : row.id)
                          }
                        >
                          <TableCell>
                            {isOpen ? (
                              <ChevronUp className="size-4 text-muted-foreground" />
                            ) : (
                              <ChevronDown className="size-4 text-muted-foreground" />
                            )}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-xs">
                            {formatDateBn(row.createdAt, { withTime: true })}
                          </TableCell>
                          <TableCell className="whitespace-nowrap">
                            <span className="font-medium">{row.userName}</span>{" "}
                            <Badge variant="outline" className="text-[10px]">
                              {row.userRole}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                row.action.includes("CANCEL") ||
                                row.action.includes("DEACTIVATE")
                                  ? "destructive"
                                  : "secondary"
                              }
                              className="tabular-nums text-[11px]"
                            >
                              {row.action}
                            </Badge>
                          </TableCell>
                          <TableCell className="font-medium">
                            {row.entity}
                          </TableCell>
                          <TableCell className="tabular-nums text-xs text-muted-foreground">
                            {row.entityId.slice(0, 14)}
                          </TableCell>
                        </TableRow>
                        {isOpen && (
                          <TableRow className="bg-muted/20 hover:bg-muted/20">
                            <TableCell colSpan={6} className="p-3">
                              <AuditDiffPanel
                                before={row.before}
                                after={row.after}
                              />
                            </TableCell>
                          </TableRow>
                        )}
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {/* Pagination */}
          {result.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-sm">
              <span className="text-muted-foreground">
                পৃষ্ঠা {toBanglaDigits(String(result.page))} /{" "}
                {toBanglaDigits(String(result.totalPages))}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={result.page <= 1}
                  onClick={() => navigateWith({ page: result.page - 1 })}
                >
                  <ChevronLeft className="mr-1 size-4" />
                  আগের পাতা
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={result.page >= result.totalPages}
                  onClick={() => navigateWith({ page: result.page + 1 })}
                >
                  পরের পাতা
                  <ChevronRight className="ml-1 size-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
