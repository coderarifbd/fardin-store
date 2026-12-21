"use client";

import { useCallback, useEffect, useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { ArrowLeft, Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { createProductAction, updateProductAction } from "@/actions/product";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LinkButton } from "@/components/ui/link-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { div, formatBDTBn, mul, round2, toBanglaDigits, toDec } from "@/lib/money";
import type {
  BrandListItem,
  CategoryListItem,
  UnitListItem,
} from "@/lib/services/catalog";
import type { ProductDetail } from "@/lib/services/product";
import { standardFactor, toBase } from "@/lib/units-core";
import {
  createProductSchema,
  type CreateProductInput,
} from "@/lib/validations/product";

interface ProductFormProps {
  mode: "create" | "edit";
  defaultLowStock?: string;
  product?: ProductDetail;
  units: UnitListItem[];
  categories: CategoryListItem[];
  brands: BrandListItem[];
}

export function ProductForm({
  mode,
  defaultLowStock,
  product,
  units,
  categories,
  brands,
}: ProductFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const standardUnits = useMemo(
    () => units.filter((u) => u.isStandard),
    [units],
  );

  const unitsById = useMemo(
    () => new Map(units.map((u) => [u.id, u])),
    [units],
  );

  const defaultBaseUnitId =
    product?.baseUnitId ??
    units.find((u) => u.name === "piece")?.id ??
    standardUnits[0]?.id ??
    units[0]?.id ??
    "";

  const defaultUnits = useMemo(() => {
    if (product && product.units.length > 0) {
      return product.units.map((u) => ({
        unitId: u.unitId,
        factor: u.unitId === product.baseUnitId ? "1" : u.factor,
        salePrice: u.salePrice ?? "",
        purchasePrice: u.purchasePrice ?? "",
        isDefaultSale: u.isDefaultSale,
        isDefaultPurchase: u.isDefaultPurchase,
      }));
    }
    return defaultBaseUnitId
      ? [
          {
            unitId: defaultBaseUnitId,
            factor: "1",
            salePrice: "",
            purchasePrice: "",
            isDefaultSale: true,
            isDefaultPurchase: true,
          },
        ]
      : [];
  }, [product, defaultBaseUnitId]);

  const buildInitialValues = useCallback(
    (): CreateProductInput => ({
      name: product?.name ?? "",
      nameBn: product?.nameBn ?? "",
      barcode: product?.barcode ?? "",
      categoryId: product?.categoryId ?? categories[0]?.id ?? "",
      brandId: product?.brandId ?? "",
      baseUnitId: defaultBaseUnitId,
      minStock: product?.minStock ?? defaultLowStock ?? "0",
      units: defaultUnits,
      hasOpeningStock: false,
      openingStock: undefined,
    }),
    [product, categories, defaultBaseUnitId, defaultLowStock, defaultUnits],
  );

  const {
    register,
    control,
    handleSubmit,
    setValue,
    getValues,
    reset,
    formState: { errors },
  } = useForm<CreateProductInput>({
    resolver: zodResolver(createProductSchema),
    defaultValues: buildInitialValues(),
  });

  // Ensure create mode ALWAYS opens completely clean even if Next.js 16 <Activity> restores a cached route
  useEffect(() => {
    if (mode !== "create") return;
    reset(buildInitialValues());
    return () => {
      reset(buildInitialValues());
    };
  }, [mode, reset, buildInitialValues]);

  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: "units",
  });

  const watchedBaseUnitId = useWatch({ control, name: "baseUnitId" });
  const watchedUnits = useWatch({ control, name: "units" });
  const watchedHasOpening = useWatch({ control, name: "hasOpeningStock" });
  const watchedOpening = useWatch({ control, name: "openingStock" });

  const baseUnit = unitsById.get(watchedBaseUnitId);
  const baseSalePriceStr = watchedUnits?.[0]?.salePrice ?? "";

  const isUnitCompatible = (unit: UnitListItem, base: UnitListItem | undefined) => {
    if (!base) return false;
    if (unit.id === base.id) return false;
    if (unit.dimension === "PACK") return true;
    return unit.isStandard && base.isStandard && unit.dimension === base.dimension;
  };

  const handleBaseUnitChange = (nextBaseId: string) => {
    const nextBase = unitsById.get(nextBaseId);
    if (!nextBase) return;

    setValue("baseUnitId", nextBaseId, { shouldValidate: true });
    const currentRows = getValues("units") ?? [];
    const currentBaseRow = currentRows[0];

    const keptExtraRows = currentRows
      .slice(1)
      .filter((row) => {
        const u = unitsById.get(row.unitId);
        return u ? isUnitCompatible(u, nextBase) : false;
      })
      .map((row) => {
        const u = unitsById.get(row.unitId);
        if (
          u &&
          u.isStandard &&
          nextBase.isStandard &&
          u.dimension === nextBase.dimension
        ) {
          return {
            ...row,
            factor: standardFactor(u, nextBase).toString(),
          };
        }
        return row;
      });

    const nextRows = [
      {
        unitId: nextBaseId,
        factor: "1",
        salePrice: currentBaseRow?.salePrice ?? "",
        purchasePrice: currentBaseRow?.purchasePrice ?? "",
        isDefaultSale: currentBaseRow?.isDefaultSale ?? true,
        isDefaultPurchase: currentBaseRow?.isDefaultPurchase ?? true,
      },
      ...keptExtraRows,
    ];

    // Ensure exactly one default sale and one default purchase
    if (!nextRows.some((r) => r.isDefaultSale)) {
      nextRows[0].isDefaultSale = true;
    }
    if (!nextRows.some((r) => r.isDefaultPurchase)) {
      nextRows[0].isDefaultPurchase = true;
    }

    replace(nextRows);

    if (getValues("hasOpeningStock")) {
      const curOpenUnit = getValues("openingStock.unitId");
      if (!nextRows.some((r) => r.unitId === curOpenUnit)) {
        setValue("openingStock.unitId", nextBaseId);
      }
    }
  };

  const handleAddUnitRow = () => {
    if (!baseUnit) return;
    const usedIds = new Set((getValues("units") ?? []).map((r) => r.unitId));
    const candidate = units.find(
      (u) => !usedIds.has(u.id) && isUnitCompatible(u, baseUnit),
    );
    if (!candidate) {
      toast.error("যোগ করার মতো আর কোনো সামঞ্জস্যপূর্ণ ইউনিট নেই");
      return;
    }

    const autoFactor =
      candidate.isStandard &&
      baseUnit.isStandard &&
      candidate.dimension === baseUnit.dimension
        ? standardFactor(candidate, baseUnit).toString()
        : "";

    append({
      unitId: candidate.id,
      factor: autoFactor,
      salePrice: "",
      purchasePrice: "",
      isDefaultSale: false,
      isDefaultPurchase: false,
    });
  };

  const handleExtraUnitSelect = (index: number, nextUnitId: string) => {
    const nextUnit = unitsById.get(nextUnitId);
    setValue(`units.${index}.unitId`, nextUnitId, { shouldValidate: true });
    if (
      nextUnit &&
      baseUnit &&
      nextUnit.isStandard &&
      baseUnit.isStandard &&
      nextUnit.dimension === baseUnit.dimension
    ) {
      setValue(
        `units.${index}.factor`,
        standardFactor(nextUnit, baseUnit).toString(),
        { shouldValidate: true },
      );
    } else {
      setValue(`units.${index}.factor`, "", { shouldValidate: false });
    }
  };

  const setDefaultFlag = (
    index: number,
    key: "isDefaultSale" | "isDefaultPurchase",
  ) => {
    const rows = getValues("units") ?? [];
    rows.forEach((_, idx) => {
      setValue(`units.${idx}.${key}`, idx === index, { shouldValidate: true });
    });
  };

  const handleRemoveRow = (index: number) => {
    if (index === 0) return;
    const rows = getValues("units") ?? [];
    const removed = rows[index];
    remove(index);
    if (removed?.isDefaultSale) {
      setValue("units.0.isDefaultSale", true);
    }
    if (removed?.isDefaultPurchase) {
      setValue("units.0.isDefaultPurchase", true);
    }
    if (
      getValues("hasOpeningStock") &&
      getValues("openingStock.unitId") === removed?.unitId
    ) {
      setValue("openingStock.unitId", getValues("baseUnitId"));
    }
  };

  const handleToggleOpeningStock = (checked: boolean) => {
    setValue("hasOpeningStock", checked);
    if (checked) {
      setValue("openingStock", {
        qty: "",
        unitId: getValues("baseUnitId"),
        costPerUnit: "",
      });
    } else {
      setValue("openingStock", undefined);
    }
  };

  // Live opening stock preview
  const openingPreview = useMemo(() => {
    if (!watchedHasOpening || !watchedOpening || !baseUnit) return null;
    const unitRow = watchedUnits?.find((r) => r.unitId === watchedOpening.unitId);
    if (!unitRow || !watchedOpening.qty || !unitRow.factor) return null;
    try {
      const qtyDec = toDec(watchedOpening.qty);
      const factorDec = toDec(unitRow.factor);
      if (qtyDec.lte(0) || factorDec.lte(0)) return null;
      const qtyBase = toBase(qtyDec, factorDec).toDecimalPlaces(3);
      let costHint = "";
      if (watchedOpening.costPerUnit && watchedOpening.costPerUnit.trim() !== "") {
        const costDec = toDec(watchedOpening.costPerUnit);
        if (costDec.gte(0)) {
          const perBase = round2(div(costDec, factorDec));
          costHint = ` | গড় ক্রয়মূল্য: ${formatBDTBn(perBase)} / ${baseUnit.nameBn}`;
        }
      }
      return `বেস স্টক: ${toBanglaDigits(qtyBase.toString())} ${baseUnit.nameBn}${costHint}`;
    } catch {
      return null;
    }
  }, [watchedHasOpening, watchedOpening, watchedUnits, baseUnit]);

  const onSubmit = (values: CreateProductInput) => {
    startTransition(async () => {
      if (mode === "edit" && product) {
        const result = await updateProductAction({
          id: product.id,
          name: values.name,
          nameBn: values.nameBn,
          barcode: values.barcode,
          categoryId: values.categoryId,
          brandId: values.brandId,
          baseUnitId: values.baseUnitId,
          minStock: values.minStock,
          units: values.units,
        });
        if (result.error) {
          toast.error(result.error);
          return;
        }
        toast.success("প্রোডাক্ট সফলভাবে আপডেট হয়েছে");
        router.push(`/products/${product.id}`);
        router.refresh();
        return;
      }

      const result = await createProductAction(values);
      if (result.error) {
        toast.error(result.error);
        return;
      }
      toast.success("নতুন প্রোডাক্ট সফলভাবে তৈরি হয়েছে");
      reset(buildInitialValues());
      router.push(result.id ? `/products/${result.id}` : "/products");
      router.refresh();
    });
  };

  const lockBaseUnit = Boolean(mode === "edit" && product?.hasStockMovements);

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      autoComplete="off"
      className="space-y-6"
      noValidate
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={mode === "edit" && product ? `/products/${product.id}` : "/products"}
            aria-label="ফিরে যান"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">
              {mode === "edit" ? "প্রোডাক্ট সম্পাদনা" : "নতুন প্রোডাক্ট"}
            </h1>
            <p className="text-sm text-muted-foreground">
              {mode === "edit"
                ? "প্রোডাক্টের তথ্য ও ইউনিট মূল্য পরিবর্তন করুন"
                : "নতুন প্রোডাক্ট, ইউনিট ও শুরুর স্টক যোগ করুন"}
            </p>
          </div>
        </div>

        <div className="hidden gap-2 md:flex">
          <LinkButton
            variant="outline"
            href={mode === "edit" && product ? `/products/${product.id}` : "/products"}
          >
            বাতিল
          </LinkButton>
          <Button type="submit" disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                সংরক্ষণ হচ্ছে...
              </>
            ) : mode === "edit" ? (
              "আপডেট করুন"
            ) : (
              "সংরক্ষণ করুন"
            )}
          </Button>
        </div>
      </div>

      {/* Section A: মূল তথ্য */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">মূল তথ্য</CardTitle>
          <CardDescription>Basic Product Information</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="p-nameBn">বাংলা নাম (ঐচ্ছিক)</Label>
            <Input
              id="p-nameBn"
              placeholder="যেমন: ১.৫ আরএম তার"
              disabled={isPending}
              {...register("nameBn")}
            />
            {errors.nameBn && (
              <p className="text-xs text-destructive">{errors.nameBn.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-name">ইংরেজি নাম *</Label>
            <Input
              id="p-name"
              placeholder="e.g. 1.5 RM Wire"
              disabled={isPending}
              {...register("name")}
            />
            {errors.name && (
              <p className="text-xs text-destructive">{errors.name.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-sku">SKU (স্বয়ংক্রিয়)</Label>
            <Input
              id="p-sku"
              value={
                mode === "edit" && product
                  ? product.sku
                  : "সেভ করার পর স্বয়ংক্রিয়ভাবে বসবে"
              }
              readOnly
              disabled
              className="bg-muted text-muted-foreground tabular-nums"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-barcode">বারকোড (ঐচ্ছিক)</Label>
            <Input
              id="p-barcode"
              placeholder="উৎপাদকের বারকোড স্ক্যান বা টাইপ করুন"
              disabled={isPending}
              {...register("barcode")}
            />
            {errors.barcode && (
              <p className="text-xs text-destructive">{errors.barcode.message}</p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-category">ক্যাটাগরি *</Label>
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => {
                const cat = categories.find((c) => c.id === field.value);
                const label = cat
                  ? cat.parentName
                    ? `${cat.parentName} → ${cat.name}`
                    : cat.name
                  : "ক্যাটাগরি নির্বাচন করুন";
                return (
                  <Select
                    value={field.value}
                    onValueChange={(val) => {
                      if (val) field.onChange(val);
                    }}
                    disabled={isPending}
                  >
                    <SelectTrigger id="p-category" className="w-full">
                      <span className="truncate">{label}</span>
                    </SelectTrigger>
                    <SelectContent>
                      {categories.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          {c.parentName ? `${c.parentName} → ${c.name}` : c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                );
              }}
            />
            {errors.categoryId && (
              <p className="text-xs text-destructive">
                {errors.categoryId.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-brand">ব্র্যান্ড (ঐচ্ছিক)</Label>
            <Controller
              control={control}
              name="brandId"
              render={({ field }) => {
                const current = field.value || "__NONE__";
                const label =
                  current === "__NONE__"
                    ? "ব্র্যান্ড নেই"
                    : (brands.find((b) => b.id === current)?.name ?? "ব্র্যান্ড নেই");
                return (
                  <Select
                    value={current}
                    onValueChange={(val) => {
                      field.onChange(val === "__NONE__" ? "" : (val ?? ""));
                    }}
                    disabled={isPending}
                  >
                    <SelectTrigger id="p-brand" className="w-full">
                      <span className="truncate">{label}</span>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__NONE__">ব্র্যান্ড নেই</SelectItem>
                      {brands.map((b) => (
                        <SelectItem key={b.id} value={b.id}>
                          {b.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                );
              }}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-baseUnit">বেস ইউনিট *</Label>
            <Select
              value={watchedBaseUnitId}
              onValueChange={(val) => {
                if (val) handleBaseUnitChange(val);
              }}
              disabled={isPending || lockBaseUnit}
            >
              <SelectTrigger id="p-baseUnit" className="w-full">
                <span>
                  {baseUnit
                    ? `${baseUnit.nameBn} (${baseUnit.name})`
                    : "বেস ইউনিট নির্বাচন করুন"}
                </span>
              </SelectTrigger>
              <SelectContent>
                {standardUnits.map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.nameBn} ({u.name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {lockBaseUnit && (
              <p className="text-xs text-muted-foreground">
                স্টক মুভমেন্ট থাকার পর বেস ইউনিট পরিবর্তন করা যাবে না।
              </p>
            )}
            {errors.baseUnitId && (
              <p className="text-xs text-destructive">
                {errors.baseUnitId.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="p-minStock">
              সর্বনিম্ন স্টক ({baseUnit?.nameBn ?? "বেস ইউনিট"})
            </Label>
            <Input
              id="p-minStock"
              inputMode="decimal"
              placeholder="0"
              disabled={isPending}
              {...register("minStock")}
            />
            {errors.minStock && (
              <p className="text-xs text-destructive">
                {errors.minStock.message}
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section B: ইউনিট ও দাম */}
      <Card>
        <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-lg">ইউনিট ও দাম</CardTitle>
            <CardDescription>
              বেস ইউনিট সবসময় প্রথম সারিতে (ফ্যাক্টর = ১)। অতিরিক্ত স্ট্যান্ডার্ড বা প্যাক ইউনিট যোগ করুন।
            </CardDescription>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleAddUnitRow}
            disabled={isPending}
          >
            <Plus className="mr-1.5 size-4" />
            ইউনিট যোগ করুন
          </Button>
        </CardHeader>

        <CardContent className="space-y-4">
          {errors.units?.root?.message && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errors.units.root.message}
            </p>
          )}
          {errors.units?.message && (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {errors.units.message}
            </p>
          )}

          <div className="space-y-3">
            {fields.map((fieldItem, index) => {
              const row = watchedUnits?.[index];
              const rowUnit = row ? unitsById.get(row.unitId) : undefined;
              const isBaseRow = index === 0;
              const isAutoStandard = Boolean(
                !isBaseRow &&
                  rowUnit &&
                  baseUnit &&
                  rowUnit.isStandard &&
                  baseUnit.isStandard &&
                  rowUnit.dimension === baseUnit.dimension,
              );
              const isPackRow = Boolean(!isBaseRow && rowUnit?.dimension === "PACK");

              // Available unit options for extra rows (compatible + not used in other rows)
              const otherUsedIds = new Set(
                (watchedUnits ?? [])
                  .filter((_, idx) => idx !== index)
                  .map((r) => r.unitId),
              );
              const extraUnitOptions = units.filter(
                (u) =>
                  !otherUsedIds.has(u.id) &&
                  (u.id === row?.unitId || isUnitCompatible(u, baseUnit)),
              );

              // Computed sale price hint when extra row salePrice is empty
              let computedSaleHint: string | null = null;
              if (
                !isBaseRow &&
                (!row?.salePrice || row.salePrice.trim() === "") &&
                baseSalePriceStr.trim() !== "" &&
                row?.factor &&
                row.factor.trim() !== ""
              ) {
                try {
                  const computed = round2(mul(baseSalePriceStr, row.factor));
                  if (computed.gte(0)) {
                    computedSaleHint = `হিসাবকৃত দাম: ${formatBDTBn(computed)}`;
                  }
                } catch {
                  // ignore invalid partial input
                }
              }

              // Live pack conversion hint
              let packHint: string | null = null;
              if (isPackRow && rowUnit && baseUnit && row?.factor) {
                try {
                  const f = toDec(row.factor);
                  if (f.gt(0)) {
                    packHint = `১ ${rowUnit.nameBn} = ${toBanglaDigits(f.toString())} ${baseUnit.nameBn}`;
                  }
                } catch {
                  // ignore partial input
                }
              }

              const rowErrors = errors.units?.[index];

              return (
                <div
                  key={fieldItem.id}
                  className="rounded-lg border bg-muted/20 p-3 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-medium">
                        {isBaseRow
                          ? `বেস ইউনিট: ${baseUnit?.nameBn ?? ""}`
                          : `অতিরিক্ত ইউনিট #${toBanglaDigits(String(index))}`}
                      </span>
                      {isBaseRow && <Badge variant="secondary">বেস</Badge>}
                      {isAutoStandard && (
                        <Badge variant="outline">অটো রূপান্তর</Badge>
                      )}
                      {isPackRow && <Badge variant="outline">প্যাক</Badge>}
                    </div>

                    {!isBaseRow && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => handleRemoveRow(index)}
                        disabled={isPending}
                      >
                        <Trash2 className="size-4 text-destructive" />
                      </Button>
                    )}
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Unit */}
                    <div className="space-y-1">
                      <Label className="text-xs">ইউনিট</Label>
                      {isBaseRow ? (
                        <Input
                          value={
                            baseUnit
                              ? `${baseUnit.nameBn} (${baseUnit.name})`
                              : ""
                          }
                          disabled
                        />
                      ) : (
                        <Select
                          value={row?.unitId ?? ""}
                          onValueChange={(val) => {
                            if (val) handleExtraUnitSelect(index, val);
                          }}
                          disabled={isPending}
                        >
                          <SelectTrigger className="w-full">
                            <span className="truncate">
                              {rowUnit
                                ? `${rowUnit.nameBn} (${rowUnit.name})`
                                : "ইউনিট নির্বাচন করুন"}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            {extraUnitOptions.map((u) => (
                              <SelectItem key={u.id} value={u.id}>
                                {u.nameBn} ({u.name})
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                      {rowErrors?.unitId && (
                        <p className="text-xs text-destructive">
                          {rowErrors.unitId.message}
                        </p>
                      )}
                    </div>

                    {/* Factor */}
                    <div className="space-y-1">
                      <Label className="text-xs">
                        ফ্যাক্টর ({baseUnit?.nameBn ?? "বেস"} / ১ ইউনিট)
                      </Label>
                      <Input
                        inputMode="decimal"
                        disabled={isPending || isBaseRow || isAutoStandard}
                        readOnly={isBaseRow || isAutoStandard}
                        placeholder={isPackRow ? "যেমন: 100" : "1"}
                        {...register(`units.${index}.factor`)}
                      />
                      {packHint && (
                        <p className="text-xs font-medium text-primary">
                          {packHint}
                        </p>
                      )}
                      {rowErrors?.factor && (
                        <p className="text-xs text-destructive">
                          {rowErrors.factor.message}
                        </p>
                      )}
                    </div>

                    {/* Sale Price */}
                    <div className="space-y-1">
                      <Label className="text-xs">বিক্রয় মূল্য (৳)</Label>
                      <Input
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={isPending}
                        {...register(`units.${index}.salePrice`)}
                      />
                      {computedSaleHint && (
                        <p className="text-xs text-muted-foreground">
                          {computedSaleHint}
                        </p>
                      )}
                      {rowErrors?.salePrice && (
                        <p className="text-xs text-destructive">
                          {rowErrors.salePrice.message}
                        </p>
                      )}
                    </div>

                    {/* Purchase Price */}
                    <div className="space-y-1">
                      <Label className="text-xs">ক্রয় মূল্য (৳)</Label>
                      <Input
                        inputMode="decimal"
                        placeholder="0.00"
                        disabled={isPending}
                        {...register(`units.${index}.purchasePrice`)}
                      />
                      {rowErrors?.purchasePrice && (
                        <p className="text-xs text-destructive">
                          {rowErrors.purchasePrice.message}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Default toggles */}
                  <div className="flex flex-wrap gap-5 pt-1 text-xs">
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="defaultSaleUnit"
                        checked={Boolean(row?.isDefaultSale)}
                        onChange={() => setDefaultFlag(index, "isDefaultSale")}
                        disabled={isPending}
                        className="accent-primary"
                      />
                      ডিফল্ট বিক্রয় ইউনিট
                    </label>
                    <label className="flex cursor-pointer items-center gap-1.5">
                      <input
                        type="radio"
                        name="defaultPurchaseUnit"
                        checked={Boolean(row?.isDefaultPurchase)}
                        onChange={() =>
                          setDefaultFlag(index, "isDefaultPurchase")
                        }
                        disabled={isPending}
                        className="accent-primary"
                      />
                      ডিফল্ট ক্রয় ইউনিট
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* Section C: শুরুর স্টক (create only) */}
      {mode === "create" && (
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-3">
              <div>
                <CardTitle className="text-lg">শুরুর স্টক (ঐচ্ছিক)</CardTitle>
                <CardDescription>
                  দোকানে আগে থেকে থাকা স্টক যোগ করলে OPENING স্টক মুভমেন্ট ও গড় ক্রয়মূল্য সেট হবে।
                </CardDescription>
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="size-4 accent-primary"
                  checked={Boolean(watchedHasOpening)}
                  onChange={(e) => handleToggleOpeningStock(e.target.checked)}
                  disabled={isPending}
                />
                শুরুর স্টক যোগ করুন
              </label>
            </div>
          </CardHeader>

          {watchedHasOpening && (
            <CardContent className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="open-qty">পরিমাণ *</Label>
                  <Input
                    id="open-qty"
                    inputMode="decimal"
                    placeholder="যেমন: 3"
                    disabled={isPending}
                    {...register("openingStock.qty")}
                  />
                  {errors.openingStock?.qty && (
                    <p className="text-xs text-destructive">
                      {errors.openingStock.qty.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="open-unit">ইউনিট *</Label>
                  <Controller
                    control={control}
                    name="openingStock.unitId"
                    render={({ field }) => {
                      const selectedUnit = unitsById.get(field.value ?? "");
                      return (
                        <Select
                          value={field.value ?? ""}
                          onValueChange={(val) => {
                            if (val) field.onChange(val);
                          }}
                          disabled={isPending}
                        >
                          <SelectTrigger id="open-unit" className="w-full">
                            <span>
                              {selectedUnit
                                ? selectedUnit.nameBn
                                : "ইউনিট নির্বাচন করুন"}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            {(watchedUnits ?? []).map((row) => {
                              const u = unitsById.get(row.unitId);
                              if (!u) return null;
                              return (
                                <SelectItem key={u.id} value={u.id}>
                                  {u.nameBn} ({u.name})
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      );
                    }}
                  />
                  {errors.openingStock?.unitId && (
                    <p className="text-xs text-destructive">
                      {errors.openingStock.unitId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="open-cost">প্রতি ইউনিট ক্রয়মূল্য (৳) *</Label>
                  <Input
                    id="open-cost"
                    inputMode="decimal"
                    placeholder="যেমন: 1800"
                    disabled={isPending}
                    {...register("openingStock.costPerUnit")}
                  />
                  {errors.openingStock?.costPerUnit && (
                    <p className="text-xs text-destructive">
                      {errors.openingStock.costPerUnit.message}
                    </p>
                  )}
                </div>
              </div>

              {openingPreview && (
                <p className="rounded-lg bg-muted px-3 py-2 text-sm font-medium">
                  {openingPreview}
                </p>
              )}
            </CardContent>
          )}
        </Card>
      )}

      {/* Spacer + Sticky Bottom Save Bar on Mobile (< md) */}
      <div className="h-20 md:hidden" />
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur md:hidden">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="outline"
            className="h-11 flex-1"
            href={
              mode === "edit" && product
                ? `/products/${product.id}`
                : "/products"
            }
          >
            বাতিল
          </LinkButton>
          <Button
            type="submit"
            className="h-11 flex-[2] font-semibold"
            disabled={isPending}
          >
            {isPending ? (
              <>
                <Loader2 className="mr-2 size-4 animate-spin" />
                সংরক্ষণ হচ্ছে...
              </>
            ) : mode === "edit" ? (
              "আপডেট করুন"
            ) : (
              "সংরক্ষণ করুন"
            )}
          </Button>
        </div>
      </div>
    </form>
  );
}
