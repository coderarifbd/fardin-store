"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  FolderKanban,
  Loader2,
  Pencil,
  Plus,
  Power,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createExpenseCategoryAction,
  deleteExpenseCategoryAction,
  toggleExpenseCategoryActiveAction,
  updateExpenseCategoryAction,
} from "@/actions/expenses";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toBanglaDigits } from "@/lib/money";
import type { ExpenseCategoryListItem } from "@/lib/services/expenses";

interface ExpenseCategoriesViewProps {
  categories: ExpenseCategoryListItem[];
}

export function ExpenseCategoriesView({
  categories,
}: ExpenseCategoriesViewProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<ExpenseCategoryListItem | null>(null);
  const [name, setName] = useState("");
  const [isPending, startTransition] = useTransition();

  const openAdd = () => {
    setEditing(null);
    setName("");
    setDialogOpen(true);
  };

  const openEdit = (cat: ExpenseCategoryListItem) => {
    setEditing(cat);
    setName(cat.name);
    setDialogOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const res = editing
        ? await updateExpenseCategoryAction({ id: editing.id, name })
        : await createExpenseCategoryAction({ name });
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        editing ? "খরচের খাত আপডেট হয়েছে" : "নতুন খরচের খাত যোগ হয়েছে",
      );
      setDialogOpen(false);
      router.refresh();
    });
  };

  const handleToggle = (cat: ExpenseCategoryListItem) => {
    startTransition(async () => {
      const res = await toggleExpenseCategoryActiveAction(cat.id, !cat.isActive);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success(
        !cat.isActive ? "খাত সক্রিয় করা হয়েছে" : "খাত নিষ্ক্রিয় করা হয়েছে",
      );
      router.refresh();
    });
  };

  const handleDelete = (cat: ExpenseCategoryListItem) => {
    if (cat.usageCount > 0) {
      toast.error("ব্যবহৃত খাত মুছে ফেলা যাবে না; প্রয়োজনে নিষ্ক্রিয় করুন");
      return;
    }
    if (!window.confirm(`"${cat.name}" খাতটি মুছে ফেলতে চান?`)) return;
    startTransition(async () => {
      const res = await deleteExpenseCategoryAction(cat.id);
      if (res.error) {
        toast.error(res.error);
        return;
      }
      toast.success("খরচের খাত মুছে ফেলা হয়েছে");
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/expenses"
            aria-label="খরচ তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">খরচের খাত</h1>
            <p className="text-sm text-muted-foreground">
              Expense Categories — ব্যবহৃত খাত মুছে ফেলা যাবে না (নিষ্ক্রিয় করা
              যাবে)
            </p>
          </div>
        </div>

        <Button type="button" onClick={openAdd}>
          <Plus className="mr-1.5 size-4" />
          নতুন খাত
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <FolderKanban className="size-4" />
            মোট {toBanglaDigits(String(categories.length))} টি খাত
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>খাতের নাম</TableHead>
                  <TableHead className="text-right">ব্যবহার</TableHead>
                  <TableHead>স্ট্যাটাস</TableHead>
                  <TableHead className="text-right">অ্যাকশন</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {categories.map((cat) => (
                  <TableRow key={cat.id}>
                    <TableCell className="font-medium">{cat.name}</TableCell>
                    <TableCell className="text-right tabular-nums text-sm">
                      {toBanglaDigits(String(cat.usageCount))} টি
                    </TableCell>
                    <TableCell>
                      <Badge variant={cat.isActive ? "secondary" : "outline"}>
                        {cat.isActive ? "সক্রিয়" : "নিষ্ক্রিয়"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEdit(cat)}
                          disabled={isPending}
                          title="নাম পরিবর্তন"
                        >
                          <Pencil className="size-3.5" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => handleToggle(cat)}
                          disabled={isPending}
                          title={cat.isActive ? "নিষ্ক্রিয় করুন" : "সক্রিয় করুন"}
                        >
                          <Power
                            className={
                              cat.isActive
                                ? "size-3.5 text-destructive"
                                : "size-3.5 text-emerald-600"
                            }
                          />
                        </Button>
                        {cat.usageCount === 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => handleDelete(cat)}
                            disabled={isPending}
                            title="মুছে ফেলুন"
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "খাতের নাম পরিবর্তন" : "নতুন খরচের খাত"}
            </DialogTitle>
            <DialogDescription>
              স্পষ্ট বাংলা নাম দিন (যেমন: বিদ্যুৎ বিল, জেনারেটর তেল)
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="cat-name">খাতের নাম *</Label>
              <Input
                id="cat-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                disabled={isPending}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setDialogOpen(false)}
                disabled={isPending}
              >
                বাতিল
              </Button>
              <Button type="submit" disabled={isPending}>
                {isPending && <Loader2 className="mr-1.5 size-4 animate-spin" />}
                সংরক্ষণ করুন
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
