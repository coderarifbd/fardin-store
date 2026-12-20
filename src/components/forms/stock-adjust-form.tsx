"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  ArrowLeft,
  Check,
  ChevronsUpDown,
  Loader2,
  Minus,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
import { toast } from "sonner";
import { createStockAdjustmentAction } from "@/actions/stock";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkButton } from "@/components/ui/link-button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  add,
  formatBDT,
  mul,
  round2,
  sub,
  toBanglaDigits,
  toDec,
} from "@/lib/money";
import type { StockAdjustProductOption } from "@/lib/services/stock";
import { cn } from "@/lib/utils";

interface StockAdjustFormProps {
  products: StockAdjustProductOption[];
  initialProductId?: string;
}

export function StockAdjustForm({
  products,
  initialProductId,
}: StockAdjustFormProps) {
  const router = useRouter();
  const initialProduct =
    products.find((p) => p.id === initialProductId) ?? null;

  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productId, setProductId] = useState<string>(initialProduct?.id ?? "");
  const [unitId, setUnitId] = useState<string>(
    initialProduct?.baseUnitId ?? initialProduct?.units[0]?.unitId ?? "",
  );
  const [reason, setReason] = useState<"ADJUSTMENT" | "DAMAGE">("ADJUSTMENT");
  const [direction, setDirection] = useState<"IN" | "OUT">("OUT");
  const [qty, setQty] = useState("");
  const [note, setNote] = useState("");
  const [isPending, startTransition] = useTransition();

  const selectedProduct = products.find((p) => p.id === productId) ?? null;
  const selectedUnit =
    selectedProduct?.units.find((u) => u.unitId === unitId) ?? null;

  const handleSelectProduct = (prod: StockAdjustProductOption) => {
    setProductId(prod.id);
    setUnitId(prod.baseUnitId || prod.units[0]?.unitId || "");
    setProductPickerOpen(false);
  };

  const handleReasonChange = (nextReason: "ADJUSTMENT" | "DAMAGE") => {
    setReason(nextReason);
    if (nextReason === "DAMAGE") {
      setDirection("OUT");
    }
  };

  // Compute live preview
  let qtyBasePreview: Decimal | null = null;
  let projectedStock: Decimal | null = null;
  let estimatedLoss: Decimal | null = null;

  if (
    selectedProduct &&
    selectedUnit &&
    qty.trim() !== "" &&
    !Number.isNaN(Number(qty)) &&
    Number(qty) > 0
  ) {
    qtyBasePreview = mul(toDec(qty), selectedUnit.factor).toDecimalPlaces(
      3,
      Decimal.ROUND_HALF_UP,
    );
    const curStock = toDec(selectedProduct.stockQty);
    projectedStock =
      direction === "IN"
        ? add(curStock, qtyBasePreview)
        : sub(curStock, qtyBasePreview);
    if (reason === "DAMAGE") {
      estimatedLoss = round2(mul(qtyBasePreview, selectedProduct.avgCost));
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();

    if (!selectedProduct || !selectedUnit) {
      toast.error("প্রোডাক্ট ও ইউনিট নির্বাচন করুন");
      return;
    }

    const trimmedQty = qty.trim();
    if (!trimmedQty || Number.isNaN(Number(trimmedQty)) || Number(trimmedQty) <= 0) {
      toast.error("সঠিক পরিমাণ লিখুন");
      return;
    }

    const qtyDec = toDec(trimmedQty);
    if (!selectedUnit.allowFraction && !qtyDec.isInteger()) {
      toast.error(
        `"${selectedUnit.nameBn}" ইউনিটে দশমিক পরিমাণ দেওয়া যাবে না`,
      );
      return;
    }

    if (projectedStock && projectedStock.lt(0)) {
      toast.error(
        `স্টক শূন্যের নিচে যেতে পারবে না (বর্তমান স্টক: ${selectedProduct.stockDisplay})`,
      );
      return;
    }

    if (note.trim().length < 2) {
      toast.error("বিস্তারিত কারণ (নোট) লেখা বাধ্যতামূলক");
      return;
    }

    startTransition(async () => {
      const res = await createStockAdjustmentAction({
        productId: selectedProduct.id,
        unitId: selectedUnit.unitId,
        direction,
        qty: trimmedQty,
        reason,
        note: note.trim(),
      });

      if (res.error) {
        toast.error(res.error);
        return;
      }

      toast.success(
        reason === "DAMAGE"
          ? "নষ্ট/হারানো স্টক সফলভাবে রেকর্ড করা হয়েছে"
          : "স্টক সমন্বয় সফলভাবে সম্পন্ন হয়েছে",
      );
      router.push(`/stock/${selectedProduct.id}`);
      router.refresh();
    });
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center gap-2">
        <LinkButton
          variant="ghost"
          size="icon"
          href="/stock"
          aria-label="স্টক তালিকায় ফিরুন"
        >
          <ArrowLeft className="size-4" />
        </LinkButton>
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            স্টক সমন্বয় / নষ্ট এন্ট্রি
          </h1>
          <p className="text-sm text-muted-foreground">
            Stock Adjustment &amp; Damage Entry
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SlidersHorizontal className="size-4" />
            সমন্বয় ফর্ম
          </CardTitle>
          <CardDescription>
            স্টক বাড়ানো বা কমানোর কারণ ও নোট বাধ্যতামূলক। নষ্ট/হারানো পণ্যের
            মূল্য ক্ষতির হিসাবে সংরক্ষিত হবে।
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-5">
            {/* Product Picker */}
            <div className="space-y-1.5">
              <Label>প্রোডাক্ট নির্বাচন করুন *</Label>
              <Popover
                open={productPickerOpen}
                onOpenChange={setProductPickerOpen}
              >
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      role="combobox"
                      aria-expanded={productPickerOpen}
                      className="w-full justify-between font-normal"
                      disabled={isPending}
                    />
                  }
                >
                  <span className="truncate">
                    {selectedProduct
                      ? `${selectedProduct.nameBn || selectedProduct.name} (${selectedProduct.sku})`
                      : "প্রোডাক্ট খুঁজুন ও নির্বাচন করুন..."}
                  </span>
                  <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                </PopoverTrigger>
                <PopoverContent className="w-[var(--anchor-width)] p-0" align="start">
                  <Command>
                    <CommandInput placeholder="নাম বা SKU লিখুন..." />
                    <CommandList>
                      <CommandEmpty>কোনো প্রোডাক্ট পাওয়া যায়নি</CommandEmpty>
                      <CommandGroup>
                        {products.map((prod) => (
                          <CommandItem
                            key={prod.id}
                            value={`${prod.name} ${prod.nameBn ?? ""} ${prod.sku}`}
                            onSelect={() => handleSelectProduct(prod)}
                          >
                            <Check
                              className={cn(
                                "mr-2 size-4",
                                prod.id === productId
                                  ? "opacity-100"
                                  : "opacity-0",
                              )}
                            />
                            <div className="flex flex-1 items-center justify-between gap-2 min-w-0">
                              <span className="truncate">
                                {prod.nameBn || prod.name}
                              </span>
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {prod.stockDisplay}
                              </span>
                            </div>
                          </CommandItem>
                        ))}
                      </CommandGroup>
                    </CommandList>
                  </Command>
                </PopoverContent>
              </Popover>

              {selectedProduct && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  <span>
                    বর্তমান স্টক:{" "}
                    <strong className="text-foreground">
                      {selectedProduct.stockDisplay}
                    </strong>{" "}
                    ({toBanglaDigits(selectedProduct.stockQty)}{" "}
                    {selectedProduct.baseUnitNameBn})
                  </span>
                  <span>
                    গড় ক্রয়মূল্য:{" "}
                    <strong className="tabular-nums text-foreground">
                      {formatBDT(selectedProduct.avgCost)}/
                      {selectedProduct.baseUnitNameBn}
                    </strong>
                  </span>
                </div>
              )}
            </div>

            {/* Reason */}
            <div className="space-y-1.5">
              <Label>কারণ *</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={reason === "ADJUSTMENT" ? "default" : "outline"}
                  onClick={() => handleReasonChange("ADJUSTMENT")}
                  disabled={isPending}
                >
                  গণনায় মিল নেই (সমন্বয়)
                </Button>
                <Button
                  type="button"
                  variant={reason === "DAMAGE" ? "destructive" : "outline"}
                  onClick={() => handleReasonChange("DAMAGE")}
                  disabled={isPending}
                >
                  নষ্ট / হারানো (Damage)
                </Button>
              </div>
            </div>

            {/* Direction */}
            <div className="space-y-1.5">
              <Label>দিক *</Label>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant={direction === "IN" ? "default" : "outline"}
                  onClick={() => setDirection("IN")}
                  disabled={isPending || reason === "DAMAGE"}
                >
                  <Plus className="mr-1.5 size-4" />
                  স্টক বৃদ্ধি (+)
                </Button>
                <Button
                  type="button"
                  variant={direction === "OUT" ? "default" : "outline"}
                  onClick={() => setDirection("OUT")}
                  disabled={isPending}
                >
                  <Minus className="mr-1.5 size-4" />
                  স্টক কমানো (−)
                </Button>
              </div>
            </div>

            {/* Unit + Qty */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>ইউনিট *</Label>
                <Select
                  value={unitId}
                  onValueChange={(val) => {
                    if (val) setUnitId(val);
                  }}
                  disabled={!selectedProduct || isPending}
                >
                  <SelectTrigger className="w-full">
                    <span>
                      {selectedUnit
                        ? selectedUnit.nameBn
                        : "প্রথমে প্রোডাক্ট নির্বাচন করুন"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {selectedProduct?.units.map((u) => (
                      <SelectItem key={u.unitId} value={u.unitId}>
                        {u.nameBn} ({u.name})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="adjust-qty">পরিমাণ *</Label>
                <Input
                  id="adjust-qty"
                  type="number"
                  inputMode="decimal"
                  step={selectedUnit?.allowFraction ? "0.001" : "1"}
                  min="0"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="0"
                  disabled={!selectedProduct || isPending}
                  className="tabular-nums"
                />
              </div>
            </div>

            {/* Live Calculation Preview */}
            {selectedProduct && qtyBasePreview && projectedStock && (
              <div
                className={cn(
                  "rounded-lg border p-3 text-sm space-y-1",
                  projectedStock.lt(0)
                    ? "border-destructive bg-destructive/10 text-destructive"
                    : "bg-muted/30",
                )}
              >
                <p>
                  বেস ইউনিটে পরিবর্তন:{" "}
                  <strong className="tabular-nums">
                    {direction === "IN" ? "+" : "−"}
                    {toBanglaDigits(qtyBasePreview.toString())}{" "}
                    {selectedProduct.baseUnitNameBn}
                  </strong>
                </p>
                <p>
                  সমন্বয়ের পর স্টক:{" "}
                  <strong className="tabular-nums">
                    {toBanglaDigits(projectedStock.toString())}{" "}
                    {selectedProduct.baseUnitNameBn}
                  </strong>
                  {projectedStock.lt(0) && " (শূন্যের নিচে যেতে পারবে না!)"}
                </p>
                {estimatedLoss !== null && (
                  <p className="font-semibold text-destructive">
                    ক্ষতির পরিমাণ (Damage Loss): {formatBDT(estimatedLoss)}
                  </p>
                )}
              </div>
            )}

            {/* Required Note */}
            <div className="space-y-1.5">
              <Label htmlFor="adjust-note">বিস্তারিত কারণ / নোট *</Label>
              <Textarea
                id="adjust-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={
                  reason === "DAMAGE"
                    ? "যেমন: বৃষ্টির পানিতে তার নষ্ট হয়েছে / গোডাউনে বাল্ব ভেঙে গেছে"
                    : "যেমন: মাসিক স্টক গণনায় ২ গজ কম পাওয়া গেছে"
                }
                rows={3}
                required
                disabled={isPending}
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              <Button
                type="submit"
                variant={reason === "DAMAGE" ? "destructive" : "default"}
                disabled={
                  isPending ||
                  !selectedProduct ||
                  Boolean(projectedStock && projectedStock.lt(0))
                }
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    সংরক্ষণ হচ্ছে...
                  </>
                ) : reason === "DAMAGE" ? (
                  "নষ্ট এন্ট্রি সংরক্ষণ করুন"
                ) : (
                  "সমন্বয় সংরক্ষণ করুন"
                )}
              </Button>
              <LinkButton variant="outline" href="/stock">
                বাতিল
              </LinkButton>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
