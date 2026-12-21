"use client";

import { useMemo, useState } from "react";
import { KeyRound, MoreHorizontal, Pencil, Plus } from "lucide-react";
import { ResetPasswordDialog } from "@/components/forms/reset-password-dialog";
import { UserFormDialog } from "@/components/forms/user-form-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { HighlightedText } from "@/components/ui/highlighted-text";
import { MobileFilterSheet } from "@/components/ui/mobile-filter-sheet";
import { SearchInput } from "@/components/ui/search-input";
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
import type { Role } from "@/generated/prisma/client";
import { toBanglaDigits } from "@/lib/money";
import { ROLE_LABELS_BN } from "@/lib/navigation";
import { rankEntityMatches } from "@/lib/search-utils";
import type { UserListItem } from "@/lib/services/user";

interface UsersTableProps {
  users: UserListItem[];
  currentUserId: string;
}

const PAGE_SIZE = 10;

const ROLE_FILTER_LABELS: Record<"ALL" | Role, string> = {
  ALL: "সব রোল",
  OWNER: "মালিক",
  MANAGER: "ম্যানেজার",
  CASHIER: "ক্যাশিয়ার",
};

const STATUS_FILTER_LABELS: Record<"ALL" | "ACTIVE" | "INACTIVE", string> = {
  ALL: "সব স্ট্যাটাস",
  ACTIVE: "সক্রিয়",
  INACTIVE: "নিষ্ক্রিয়",
};

export function UsersTable({ users, currentUserId }: UsersTableProps) {
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "ACTIVE" | "INACTIVE"
  >("ALL");
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserListItem | null>(null);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<UserListItem | null>(null);

  const filtered = useMemo(() => {
    const base = users.filter((u) => {
      if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
      if (statusFilter === "ACTIVE" && !u.isActive) return false;
      if (statusFilter === "INACTIVE" && u.isActive) return false;
      return true;
    });
    const query = search.trim();
    if (!query) return base;
    return rankEntityMatches(
      base,
      (u) => ({
        primary: u.name,
        code: u.phone,
      }),
      query,
    );
  }, [users, search, roleFilter, statusFilter]);

  const activeFilterCount =
    (roleFilter !== "ALL" ? 1 : 0) + (statusFilter !== "ALL" ? 1 : 0);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const handleOpenCreate = () => {
    setEditingUser(null);
    setFormOpen(true);
  };

  const handleOpenEdit = (user: UserListItem) => {
    setEditingUser(user);
    setFormOpen(true);
  };

  const handleOpenReset = (user: UserListItem) => {
    setResetTarget(user);
    setResetOpen(true);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">ইউজার ম্যানেজমেন্ট</h1>
          <p className="text-sm text-muted-foreground">
            দোকানের ইউজার তৈরি, সম্পাদনা এবং পাসওয়ার্ড রিসেট করুন
          </p>
        </div>
        <Button onClick={handleOpenCreate} className="h-11 md:h-9">
          <Plus className="mr-1.5 size-4" />
          নতুন ইউজার
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            ইউজার তালিকা ({toBanglaDigits(String(filtered.length))})
          </CardTitle>

          <div className="mt-3 flex items-center gap-2">
            <SearchInput
              value={search}
              onValueChange={(next) => {
                setSearch(next);
                setPage(1);
              }}
              placeholder="নাম বা ফোন…"
              containerClassName="flex-1"
            />

            <MobileFilterSheet
              activeCount={activeFilterCount}
              title="ইউজার ফিল্টার"
              onReset={() => {
                setRoleFilter("ALL");
                setStatusFilter("ALL");
                setPage(1);
              }}
            >
              <Select
                value={roleFilter}
                onValueChange={(val) => {
                  if (val) {
                    setRoleFilter(val as "ALL" | Role);
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger className="w-full md:w-36">
                  <span>{ROLE_FILTER_LABELS[roleFilter]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">সব রোল</SelectItem>
                  <SelectItem value="OWNER">মালিক</SelectItem>
                  <SelectItem value="MANAGER">ম্যানেজার</SelectItem>
                  <SelectItem value="CASHIER">ক্যাশিয়ার</SelectItem>
                </SelectContent>
              </Select>

              <Select
                value={statusFilter}
                onValueChange={(val) => {
                  if (val) {
                    setStatusFilter(val as "ALL" | "ACTIVE" | "INACTIVE");
                    setPage(1);
                  }
                }}
              >
                <SelectTrigger className="w-full md:w-36">
                  <span>{STATUS_FILTER_LABELS[statusFilter]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="ALL">সব স্ট্যাটাস</SelectItem>
                  <SelectItem value="ACTIVE">সক্রিয়</SelectItem>
                  <SelectItem value="INACTIVE">নিষ্ক্রিয়</SelectItem>
                </SelectContent>
              </Select>
            </MobileFilterSheet>
          </div>
        </CardHeader>

        <CardContent>
          {pageItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-lg border border-dashed py-10 text-center px-4">
              <p className="text-sm font-medium">
                {search.trim()
                  ? `কোনো ফলাফল নেই — “${search.trim()}”`
                  : "কোনো ইউজার পাওয়া যায়নি"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                ফিল্টার পরিবর্তন করুন অথবা নতুন ইউজার যোগ করুন।
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Stacked Cards (< md) */}
              <div className="space-y-2.5 md:hidden">
                {pageItems.map((u) => {
                  const isSelf = u.id === currentUserId;
                  return (
                    <div
                      key={u.id}
                      className="rounded-lg border bg-card p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="break-words text-sm font-semibold">
                            <HighlightedText text={u.name} query={search} />
                            {isSelf && (
                              <Badge variant="outline" className="ml-1.5 text-[10px]">
                                আপনি
                              </Badge>
                            )}
                          </p>
                          <p className="mt-0.5 tabular-nums text-xs text-muted-foreground">
                            <HighlightedText text={u.phone} query={search} />
                          </p>
                        </div>

                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-10 shrink-0 -mr-1.5 -mt-1"
                                aria-label="অ্যাকশন"
                              />
                            }
                          >
                            <MoreHorizontal className="size-5" />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44">
                            <DropdownMenuItem onClick={() => handleOpenEdit(u)}>
                              <Pencil className="mr-2 size-4" />
                              সম্পাদনা
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleOpenReset(u)}>
                              <KeyRound className="mr-2 size-4" />
                              পাসওয়ার্ড রিসেট
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>

                      <div className="flex items-center gap-1.5 border-t pt-2">
                        <Badge
                          variant={u.role === "OWNER" ? "default" : "secondary"}
                          className="text-[11px]"
                        >
                          {ROLE_LABELS_BN[u.role]}
                        </Badge>
                        <Badge
                          variant={u.isActive ? "secondary" : "destructive"}
                          className="text-[11px]"
                        >
                          {u.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                        </Badge>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Table (md+) */}
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>নাম</TableHead>
                      <TableHead>ফোন নম্বর</TableHead>
                      <TableHead>রোল</TableHead>
                      <TableHead>স্ট্যাটাস</TableHead>
                      <TableHead className="text-right">অ্যাকশন</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pageItems.map((u) => {
                      const isSelf = u.id === currentUserId;
                      return (
                        <TableRow key={u.id}>
                          <TableCell className="font-medium">
                            <HighlightedText text={u.name} query={search} />
                            {isSelf && (
                              <Badge variant="outline" className="ml-2">
                                আপনি
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="tabular-nums text-xs sm:text-sm">
                            <HighlightedText text={u.phone} query={search} />
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={
                                u.role === "OWNER" ? "default" : "secondary"
                              }
                            >
                              {ROLE_LABELS_BN[u.role]}
                            </Badge>
                          </TableCell>
                          <TableCell>
                            <Badge
                              variant={u.isActive ? "secondary" : "destructive"}
                            >
                              {u.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenEdit(u)}
                              >
                                <Pencil className="size-3.5" />
                                <span className="hidden sm:inline">এডিট</span>
                              </Button>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => handleOpenReset(u)}
                              >
                                <KeyRound className="size-3.5" />
                                <span className="hidden sm:inline">পাসওয়ার্ড</span>
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-muted-foreground">
              <span>
                পৃষ্ঠা {toBanglaDigits(String(safePage))} /{" "}
                {toBanglaDigits(String(totalPages))}
              </span>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  আগের পৃষ্ঠা
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  পরের পৃষ্ঠা
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <UserFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        user={editingUser}
        currentUserId={currentUserId}
      />

      <ResetPasswordDialog
        open={resetOpen}
        onOpenChange={setResetOpen}
        user={resetTarget}
      />
    </div>
  );
}
