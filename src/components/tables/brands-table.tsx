"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createBrandAction,
  deleteBrandAction,
  updateBrandAction,
} from "@/actions/catalog";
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { toBanglaDigits } from "@/lib/money";
import type { BrandListItem } from "@/lib/services/catalog";
import { brandSchema, type BrandInput } from "@/lib/validations/catalog";

interface BrandsTableProps {
  brands: BrandListItem[];
}

export function BrandsTable({ brands }: BrandsTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<BrandListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [, startDelete] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter((b) => b.name.toLowerCase().includes(q));
  }, [brands, search]);

  const handleDelete = (brand: BrandListItem) => {
    if (brand.productCount > 0) {
      toast.error(
        "এই ব্র্যান্ডটি প্রোডাক্টে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
      );
      return;
    }
    if (!window.confirm(`"${brand.name}" ব্র্যান্ডটি মুছে ফেলতে চান?`)) {
      return;
    }
    setDeletingId(brand.id);
    startDelete(async () => {
      const result = await deleteBrandAction(brand.id);
      setDeletingId(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ব্র্যান্ড মুছে ফেলা হয়েছে");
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
            <h1 className="text-2xl font-bold tracking-tight">ব্র্যান্ড</h1>
            <p className="text-sm text-muted-foreground">
              প্রোডাক্টের ব্র্যান্ড তালিকা (Brands)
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
          নতুন ব্র্যান্ড
        </Button>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            ব্র্যান্ড তালিকা ({toBanglaDigits(String(filtered.length))})
          </CardTitle>
          <div className="relative mt-3 max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ব্র্যান্ড খুঁজুন..."
              className="pl-8"
            />
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              কোনো ব্র্যান্ড পাওয়া যায়নি
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>ব্র্যান্ডের নাম</TableHead>
                    <TableHead>প্রোডাক্ট</TableHead>
                    <TableHead className="text-right">অ্যাকশন</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((b) => (
                    <TableRow key={b.id}>
                      <TableCell className="font-medium">{b.name}</TableCell>
                      <TableCell>
                        {toBanglaDigits(String(b.productCount))} টি
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => {
                              setEditing(b);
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
                            disabled={deletingId === b.id}
                            onClick={() => handleDelete(b)}
                          >
                            {deletingId === b.id ? (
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
              {editing ? "ব্র্যান্ড সম্পাদনা" : "নতুন ব্র্যান্ড যোগ করুন"}
            </DialogTitle>
            <DialogDescription>ব্র্যান্ডের নাম লিখুন।</DialogDescription>
          </DialogHeader>
          {dialogOpen && (
            <BrandDialogForm
              key={editing?.id ?? "new"}
              brand={editing}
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

function BrandDialogForm({
  brand,
  onSuccess,
  onCancel,
}: {
  brand: BrandListItem | null;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<BrandInput>({
    resolver: zodResolver(brandSchema),
    defaultValues: {
      name: brand?.name ?? "",
    },
  });

  const onSubmit = (values: BrandInput) => {
    startTransition(async () => {
      const result = brand
        ? await updateBrandAction({ ...values, id: brand.id })
        : await createBrandAction(values);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(
        brand ? "ব্র্যান্ড আপডেট হয়েছে" : "নতুন ব্র্যান্ড তৈরি হয়েছে",
      );
      onSuccess();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="space-y-1.5">
        <Label htmlFor="brand-name">ব্র্যান্ডের নাম</Label>
        <Input
          id="brand-name"
          placeholder="যেমন: BRB, Walton, Superstar"
          disabled={isPending}
          {...register("name")}
        />
        {errors.name && (
          <p className="text-xs text-destructive">{errors.name.message}</p>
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
          ) : brand ? (
            "সংরক্ষণ করুন"
          ) : (
            "তৈরি করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
