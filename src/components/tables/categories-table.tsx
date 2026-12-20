"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createCategoryAction,
  deleteCategoryAction,
  updateCategoryAction,
} from "@/actions/catalog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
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
import { toBanglaDigits } from "@/lib/money";
import type { CategoryListItem } from "@/lib/services/catalog";
import { categorySchema, type CategoryInput } from "@/lib/validations/catalog";

interface CategoriesTableProps {
  categories: CategoryListItem[];
}

export function CategoriesTable({ categories }: CategoriesTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<CategoryListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [, startDelete] = useTransition();

  const rootCategories = useMemo(
    () => categories.filter((c) => !c.parentId),
    [categories],
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.parentName?.toLowerCase().includes(q) ?? false),
    );
  }, [categories, search]);

  const handleDelete = (cat: CategoryListItem) => {
    if (cat.productCount > 0 || cat.childCount > 0) {
      toast.error(
        "এই ক্যাটাগরিটি প্রোডাক্ট বা সাব-ক্যাটাগরিতে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
      );
      return;
    }
    if (!window.confirm(`"${cat.name}" ক্যাটাগরিটি মুছে ফেলতে চান?`)) {
      return;
    }
    setDeletingId(cat.id);
    startDelete(async () => {
      const result = await deleteCategoryAction(cat.id);
      setDeletingId(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ক্যাটাগরি মুছে ফেলা হয়েছে");
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href="/products"
            aria-label="প্রোডাক্ট তালিকায় ফিরুন"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">ক্যাটাগরি</h1>
            <p className="text-sm text-muted-foreground">
              মূল ক্যাটাগরি ও সাব-ক্যাটাগরি (যেমন: তার → হাউস ওয়্যারিং)
            </p>
          </div>
        </div>
        <Button
          onClick={() => {
            setEditing(null);
            setDialogOpen(true);
          }}
          className="w-full sm:w-auto"
        >
          <Plus className="mr-1.5 size-4" />
          নতুন ক্যাটাগরি
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            ক্যাটাগরি তালিকা ({toBanglaDigits(String(filtered.length))})
          </CardTitle>
          <div className="relative mt-3 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ক্যাটাগরি খুঁজুন..."
              className="pl-8"
            />
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              কোনো ক্যাটাগরি পাওয়া যায়নি
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>নাম</TableHead>
                    <TableHead>ধরন</TableHead>
                    <TableHead>প্রোডাক্ট</TableHead>
                    <TableHead className="text-right">অ্যাকশন</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">
                        {c.parentName ? (
                          <span>
                            <span className="text-muted-foreground">
                              {c.parentName} →{" "}
                            </span>
                            {c.name}
                          </span>
                        ) : (
                          c.name
                        )}
                      </TableCell>
                      <TableCell>
                        <Badge variant={c.parentId ? "outline" : "secondary"}>
                          {c.parentId ? "সাব-ক্যাটাগরি" : "মূল ক্যাটাগরি"}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        {toBanglaDigits(String(c.productCount))} টি
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditing(c);
                              setDialogOpen(true);
                            }}
                          >
                            <Pencil className="size-3.5" />
                            <span className="hidden sm:inline">এডিট</span>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={deletingId === c.id}
                            onClick={() => handleDelete(c)}
                          >
                            {deletingId === c.id ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <Trash2 className="size-3.5 text-destructive" />
                            )}
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing ? "ক্যাটাগরি সম্পাদনা" : "নতুন ক্যাটাগরি যোগ করুন"}
            </DialogTitle>
            <DialogDescription>
              চাইলে একটি মূল ক্যাটাগরির অধীনে সাব-ক্যাটাগরি হিসেবে যুক্ত করুন।
            </DialogDescription>
          </DialogHeader>
          {dialogOpen && (
            <CategoryDialogForm
              key={editing?.id ?? "new"}
              category={editing}
              rootCategories={rootCategories}
              onSuccess={() => {
                setDialogOpen(false);
                router.refresh();
              }}
              onCancel={() => setDialogOpen(false)}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CategoryDialogForm({
  category,
  rootCategories,
  onSuccess,
  onCancel,
}: {
  category: CategoryListItem | null;
  rootCategories: CategoryListItem[];
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const selectableParents = rootCategories.filter(
    (r) => r.id !== category?.id,
  );
  const disableParent = Boolean(category && category.childCount > 0);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<CategoryInput>({
    resolver: zodResolver(categorySchema),
    defaultValues: {
      name: category?.name ?? "",
      parentId: category?.parentId ?? "",
    },
  });

  const onSubmit = (values: CategoryInput) => {
    const payload = {
      name: values.name,
      parentId: values.parentId || null,
    };
    startTransition(async () => {
      const result = category
        ? await updateCategoryAction({ ...payload, id: category.id })
        : await createCategoryAction(payload);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        category ? "ক্যাটাগরি আপডেট হয়েছে" : "নতুন ক্যাটাগরি তৈরি হয়েছে",
      );
      onSuccess();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="cat-name">ক্যাটাগরির নাম</Label>
        <Input
          id="cat-name"
          placeholder="যেমন: হাউস ওয়্যারিং"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
        )}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="cat-parent">মূল ক্যাটাগরি (ঐচ্ছিক)</Label>
        <Controller
          control={control}
          name="parentId"
          render={({ field }) => {
            const currentVal = field.value || "__NONE__";
            const currentLabel =
              currentVal === "__NONE__"
                ? "কোনোটি নয় (মূল ক্যাটাগরি)"
                : (selectableParents.find((p) => p.id === currentVal)?.name ??
                  "নির্বাচন করুন");

            return (
              <Select
                value={currentVal}
                onValueChange={(val) => {
                  field.onChange(val === "__NONE__" ? "" : (val ?? ""));
                }}
                disabled={isPending || disableParent}
              >
                <SelectTrigger id="cat-parent" className="w-full">
                  <span>{currentLabel}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__NONE__">
                    কোনোটি নয় (মূল ক্যাটাগরি)
                  </SelectItem>
                  {selectableParents.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            );
          }}
        />
        {disableParent && (
          <p className="text-xs text-muted-foreground">
            সাব-ক্যাটাগরি থাকার কারণে এটিকে সাব-ক্যাটাগরি করা যাবে না।
          </p>
        )}
      </div>

      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isPending}
        >
          বাতিল
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? (
            <>
              <Loader2 className="mr-2 size-4 animate-spin" />
              সংরক্ষণ হচ্ছে...
            </>
          ) : category ? (
            "সংরক্ষণ করুন"
          ) : (
            "তৈরি করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
