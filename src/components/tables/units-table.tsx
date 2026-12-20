"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createUnitAction,
  deleteUnitAction,
  updateUnitAction,
} from "@/actions/catalog";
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
import type { UnitDimension } from "@/generated/prisma/client";
import { toBanglaDigits } from "@/lib/money";
import type { UnitListItem } from "@/lib/services/catalog";
import { unitSchema, type UnitInput } from "@/lib/validations/catalog";

const DIMENSION_LABELS_BN: Record<UnitDimension, string> = {
  LENGTH: "দৈর্ঘ্য (LENGTH)",
  COUNT: "সংখ্যা (COUNT)",
  WEIGHT: "ওজন (WEIGHT)",
  PACK: "প্যাক (PACK)",
};

const DIMENSION_FILTER_LABELS: Record<"ALL" | UnitDimension, string> = {
  ALL: "সব মাত্রা",
  LENGTH: "দৈর্ঘ্য",
  COUNT: "সংখ্যা",
  WEIGHT: "ওজন",
  PACK: "প্যাক",
};

interface UnitsTableProps {
  units: UnitListItem[];
  canEdit: boolean;
}

export function UnitsTable({ units, canEdit }: UnitsTableProps) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [dimFilter, setDimFilter] = useState<"ALL" | UnitDimension>("ALL");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingUnit, setEditingUnit] = useState<UnitListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [, startDelete] = useTransition();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return units.filter((u) => {
      if (dimFilter !== "ALL" && u.dimension !== dimFilter) return false;
      if (q) {
        return (
          u.name.toLowerCase().includes(q) ||
          u.nameBn.toLowerCase().includes(q) ||
          u.symbol.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [units, search, dimFilter]);

  const handleDelete = (unit: UnitListItem) => {
    if (unit.usageCount > 0) {
      toast.error(
        "এই ইউনিটটি প্রোডাক্টে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
      );
      return;
    }
    if (!window.confirm(`"${unit.nameBn}" ইউনিটটি মুছে ফেলতে চান?`)) {
      return;
    }
    setDeletingId(unit.id);
    startDelete(async () => {
      const result = await deleteUnitAction(unit.id);
      setDeletingId(null);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("ইউনিট মুছে ফেলা হয়েছে");
      router.refresh();
    });
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">ইউনিট ম্যানেজমেন্ট</h1>
          <p className="text-sm text-muted-foreground">
            পরিমাপ ও প্যাক ইউনিট তালিকা (Units)
          </p>
        </div>
        {canEdit && (
          <Button
            onClick={() => {
              setEditingUnit(null);
              setDialogOpen(true);
            }}
            className="w-full sm:w-auto"
          >
            <Plus className="mr-1.5 size-4" />
            নতুন ইউনিট
          </Button>
        )}
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base font-semibold">
            ইউনিট তালিকা ({toBanglaDigits(String(filtered.length))})
          </CardTitle>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="নাম বা প্রতীক দিয়ে খুঁজুন..."
                className="pl-8"
              />
            </div>
            <Select
              value={dimFilter}
              onValueChange={(val) => {
                if (val) setDimFilter(val as "ALL" | UnitDimension);
              }}
            >
              <SelectTrigger className="w-full sm:w-44">
                <span>{DIMENSION_FILTER_LABELS[dimFilter]}</span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">সব মাত্রা</SelectItem>
                <SelectItem value="LENGTH">দৈর্ঘ্য</SelectItem>
                <SelectItem value="COUNT">সংখ্যা</SelectItem>
                <SelectItem value="WEIGHT">ওজন</SelectItem>
                <SelectItem value="PACK">প্যাক</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>

        <CardContent>
          {filtered.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              কোনো ইউনিট পাওয়া যায়নি
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>বাংলা নাম</TableHead>
                    <TableHead>ইংরেজি নাম</TableHead>
                    <TableHead>প্রতীক</TableHead>
                    <TableHead>মাত্রা</TableHead>
                    <TableHead>স্ট্যান্ডার্ড মান</TableHead>
                    <TableHead>ভগ্নাংশ</TableHead>
                    {canEdit && (
                      <TableHead className="text-right">অ্যাকশন</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((u) => (
                    <TableRow key={u.id}>
                      <TableCell className="font-medium">{u.nameBn}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {u.name}
                      </TableCell>
                      <TableCell className="tabular-nums text-xs">
                        {u.symbol}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline">
                          {DIMENSION_LABELS_BN[u.dimension]}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums text-xs">
                        {u.toStandard}
                      </TableCell>
                      <TableCell>
                        <Badge
                          variant={u.allowFraction ? "secondary" : "outline"}
                        >
                          {u.allowFraction ? "হ্যাঁ" : "না"}
                        </Badge>
                      </TableCell>
                      {canEdit && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => {
                                setEditingUnit(u);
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
                              disabled={deletingId === u.id}
                              onClick={() => handleDelete(u)}
                              title={
                                u.usageCount > 0
                                  ? "প্রোডাক্টে ব্যবহৃত ইউনিট মুছে ফেলা যাবে না"
                                  : "মুছে ফেলুন"
                              }
                            >
                              {deletingId === u.id ? (
                                <Loader2 className="size-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="size-3.5 text-destructive" />
                              )}
                            </Button>
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {canEdit && (
        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>
                {editingUnit ? "ইউনিট সম্পাদনা" : "নতুন ইউনিট যোগ করুন"}
              </DialogTitle>
              <DialogDescription>
                ইউনিটের বাংলা ও ইংরেজি নাম, মাত্রা এবং রূপান্তর মান দিন।
              </DialogDescription>
            </DialogHeader>
            {dialogOpen && (
              <UnitDialogForm
                key={editingUnit?.id ?? "new"}
                unit={editingUnit}
                onSuccess={() => {
                  setDialogOpen(false);
                  router.refresh();
                }}
                onCancel={() => setDialogOpen(false)}
              />
            )}
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

function UnitDialogForm({
  unit,
  onSuccess,
  onCancel,
}: {
  unit: UnitListItem | null;
  onSuccess: () => void;
  onCancel: () => void;
}) {
  const [isPending, startTransition] = useTransition();

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<UnitInput>({
    resolver: zodResolver(unitSchema),
    defaultValues: unit
      ? {
          name: unit.name,
          nameBn: unit.nameBn,
          symbol: unit.symbol,
          dimension: unit.dimension,
          toStandard: unit.toStandard,
          isStandard: unit.isStandard,
          allowFraction: unit.allowFraction,
        }
      : {
          name: "",
          nameBn: "",
          symbol: "",
          dimension: "PACK",
          toStandard: "1",
          isStandard: false,
          allowFraction: false,
        },
  });

  const onSubmit = (values: UnitInput) => {
    startTransition(async () => {
      const result = unit
        ? await updateUnitAction({ ...values, id: unit.id })
        : await createUnitAction(values);

      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success(unit ? "ইউনিট আপডেট হয়েছে" : "নতুন ইউনিট তৈরি হয়েছে");
      onSuccess();
    });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="unit-nameBn">বাংলা নাম</Label>
          <Input
            id="unit-nameBn"
            placeholder="যেমন: কার্টন"
            disabled={isPending}
            {...register("nameBn")}
          />
          {errors.nameBn && (
            <p className="text-xs text-destructive">{errors.nameBn.message}</p>
          )}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="unit-name">ইংরেজি নাম</Label>
          <Input
            id="unit-name"
            placeholder="e.g. carton"
            disabled={isPending}
            {...register("name")}
          />
          {errors.name && (
            <p className="text-xs text-destructive">{errors.name.message}</p>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="unit-symbol">প্রতীক (Symbol)</Label>
          <Input
            id="unit-symbol"
            placeholder="e.g. ctn"
            disabled={isPending}
            {...register("symbol")}
          />
          {errors.symbol && (
            <p className="text-xs text-destructive">{errors.symbol.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="unit-dimension">মাত্রা (Dimension)</Label>
          <Controller
            control={control}
            name="dimension"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={(val) => {
                  if (val) field.onChange(val as UnitDimension);
                }}
                disabled={isPending}
              >
                <SelectTrigger id="unit-dimension" className="w-full">
                  <span>{DIMENSION_LABELS_BN[field.value]}</span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="LENGTH">দৈর্ঘ্য (LENGTH)</SelectItem>
                  <SelectItem value="COUNT">সংখ্যা (COUNT)</SelectItem>
                  <SelectItem value="WEIGHT">ওজন (WEIGHT)</SelectItem>
                  <SelectItem value="PACK">প্যাক (PACK)</SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="unit-toStandard">স্ট্যান্ডার্ড রূপান্তর মান (toStandard)</Label>
        <Input
          id="unit-toStandard"
          inputMode="decimal"
          placeholder="1"
          disabled={isPending}
          {...register("toStandard")}
        />
        {errors.toStandard && (
          <p className="text-xs text-destructive">{errors.toStandard.message}</p>
        )}
      </div>

      <div className="flex flex-wrap gap-4 pt-1">
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            disabled={isPending}
            {...register("isStandard")}
          />
          স্ট্যান্ডার্ড ইউনিট
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-primary"
            disabled={isPending}
            {...register("allowFraction")}
          />
          ভগ্নাংশ পরিমাণ অনুমোদিত
        </label>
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
          ) : unit ? (
            "সংরক্ষণ করুন"
          ) : (
            "তৈরি করুন"
          )}
        </Button>
      </DialogFooter>
    </form>
  );
}
