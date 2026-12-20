"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronsUpDown,
  Loader2,
  Search,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createPurchaseAction,
  updateDraftPurchaseAction,
} from "@/actions/purchase";
import { QuickSupplier } from "@/components/forms/quick-supplier";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  add,
  formatBDT,
  mul,
  round2,
  sub,
  toBanglaDigits,
  toDec,
} from "@/lib/money";
import { syncPaidOnTotalChange } from "@/lib/paid-sync";
import type {
  PurchaseDetailData,
  PurchaseFormAccountOption,
  PurchaseFormProductOption,
  PurchaseFormSupplierOption,
} from "@/lib/services/purchase";
import { toBase, validateQty } from "@/lib/units-core";

interface LineRow {
  key: string;
  productId: string;
  unitId: string;
  qty: string;
  unitPrice: string;
}

interface PurchaseFormProps {
  mode: "create" | "edit";
  todayYmd: string;
  draft?: PurchaseDetailData;
  initialSuppliers: PurchaseFormSupplierOption[];
  accounts: PurchaseFormAccountOption[];
  products: PurchaseFormProductOption[];
}

function safeDec(val: string): Decimal {
  if (!val || val.trim() === "") return new Decimal(0);
  try {
    const d = new Decimal(val.trim());
    return d.isFinite() ? d : new Decimal(0);
  } catch {
    return new Decimal(0);
  }
}

export function PurchaseForm({
  mode,
  todayYmd,
  draft,
  initialSuppliers,
  accounts,
  products,
}: PurchaseFormProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [submittingStatus, setSubmittingStatus] = useState<
    "DRAFT" | "POSTED" | null
  >(null);

  const [suppliers, setSuppliers] =
    useState<PurchaseFormSupplierOption[]>(initialSuppliers);
  const [supplierPopoverOpen, setSupplierPopoverOpen] = useState(false);
  const [supplierQuery, setSupplierQuery] = useState("");

  const [supplierId, setSupplierId] = useState(draft?.supplierId ?? "");
  const [date, setDate] = useState(draft?.dateYmd ?? todayYmd);
  const [supplierMemoNo, setSupplierMemoNo] = useState(
    draft?.supplierMemoNo ?? "",
  );
  const [discount, setDiscount] = useState(
    draft && !toDec(draft.discount).isZero() ? draft.discount : "",
  );
  const [transportCost, setTransportCost] = useState(
    draft && !toDec(draft.transportCost).isZero() ? draft.transportCost : "",
  );
  // If editing a draft with an intentional partial payment (due > 0), start with manual mode
  const [paidEdited, setPaidEdited] = useState<boolean>(() =>
    Boolean(draft && toDec(draft.due).gt(0)),
  );
  const [manualPaid, setManualPaid] = useState<string>(() =>
    draft && toDec(draft.due).gt(0) ? draft.paid : "",
  );
  const [cappedNote, setCappedNote] = useState<string | null>(null);
  const [accountId, setAccountId] = useState(
    draft?.accountId ??
      accounts.find((a) => a.type === "CASH")?.id ??
      accounts[0]?.id ??
      "",
  );
  const [note, setNote] = useState(draft?.note ?? "");

  const [lines, setLines] = useState<LineRow[]>(() => {
    if (!draft) return [];
    return draft.items.map((item, idx) => ({
      key: `${item.id}-${idx}`,
      productId: item.productId,
      unitId: item.unitId,
      qty: item.qty,
      unitPrice: item.unitPrice,
    }));
  });

  // Keyboard-friendly product search
  const [productQuery, setProductQuery] = useState("");
  const [productListOpen, setProductListOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const productsById = useMemo(
    () => new Map(products.map((p) => [p.id, p])),
    [products],
  );

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim().toLowerCase();
    if (!q) return suppliers;
    return suppliers.filter(
      (s) =>
        s.name.toLowerCase().includes(q) ||
        (s.phone?.toLowerCase().includes(q) ?? false),
    );
  }, [suppliers, supplierQuery]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return products.slice(0, 12);
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.nameBn?.toLowerCase().includes(q) ?? false) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode?.toLowerCase().includes(q) ?? false),
      )
      .slice(0, 12);
  }, [products, productQuery]);

  const addProductLine = (product: PurchaseFormProductOption) => {
    const defaultUnit =
      product.units.find((u) => u.isDefaultPurchase) ??
      product.units.find((u) => u.unitId === product.baseUnitId) ??
      product.units[0];

    if (!defaultUnit) {
      toast.error("এই প্রোডাক্টে কোনো ইউনিট সেট করা নেই");
      return;
    }

    setLines((prev) => {
      const existingIdx = prev.findIndex(
        (l) => l.productId === product.id && l.unitId === defaultUnit.unitId,
      );
      if (existingIdx >= 0) {
        const next = [...prev];
        const existing = next[existingIdx]!;
        const mergedQty = add(safeDec(existing.qty), 1).toString();
        next[existingIdx] = { ...existing, qty: mergedQty };
        toast.info(
          `"${product.nameBn || product.name}" (${defaultUnit.nameBn}) একই লাইনে যোগ করা হয়েছে`,
        );
        return next;
      }

      return [
        ...prev,
        {
          key: `${product.id}-${defaultUnit.unitId}-${Date.now()}`,
          productId: product.id,
          unitId: defaultUnit.unitId,
          qty: "1",
          unitPrice: defaultUnit.purchasePrice ?? "",
        },
      ];
    });

    setProductQuery("");
    setProductListOpen(false);
    setHighlightedIdx(0);
    searchInputRef.current?.focus();
  };

  const handleProductSearchKeyDown = (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setProductListOpen(true);
      setHighlightedIdx((prev) =>
        filteredProducts.length > 0 ? (prev + 1) % filteredProducts.length : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setProductListOpen(true);
      setHighlightedIdx((prev) =>
        filteredProducts.length > 0
          ? (prev - 1 + filteredProducts.length) % filteredProducts.length
          : 0,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      const q = productQuery.trim().toLowerCase();
      // Exact barcode/SKU match first
      const exact = products.find(
        (p) =>
          p.sku.toLowerCase() === q ||
          (p.barcode && p.barcode.toLowerCase() === q),
      );
      if (exact) {
        addProductLine(exact);
        return;
      }
      const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
      if (target) {
        addProductLine(target);
      }
    } else if (e.key === "Escape") {
      setProductListOpen(false);
    }
  };

  const handleLineUnitChange = (index: number, nextUnitId: string) => {
    setLines((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const product = productsById.get(target.productId);
      const nextUnit = product?.units.find((u) => u.unitId === nextUnitId);

      // Merge if another line already has the same productId + nextUnitId
      const duplicateIdx = prev.findIndex(
        (l, idx) =>
          idx !== index &&
          l.productId === target.productId &&
          l.unitId === nextUnitId,
      );

      if (duplicateIdx >= 0) {
        const next = prev.filter((_, idx) => idx !== index);
        const adjustedIdx = duplicateIdx > index ? duplicateIdx - 1 : duplicateIdx;
        const dupRow = next[adjustedIdx]!;
        next[adjustedIdx] = {
          ...dupRow,
          qty: add(safeDec(dupRow.qty), safeDec(target.qty)).toString(),
        };
        toast.info("একই প্রোডাক্ট ও ইউনিটের লাইন একত্র করা হয়েছে");
        return next;
      }

      const next = [...prev];
      next[index] = {
        ...target,
        unitId: nextUnitId,
        unitPrice: nextUnit?.purchasePrice ?? target.unitPrice,
      };
      return next;
    });
  };

  const handleLineChange = (
    index: number,
    field: "qty" | "unitPrice",
    value: string,
  ) => {
    setLines((prev) => {
      const next = [...prev];
      next[index] = { ...next[index]!, [field]: value };
      return next;
    });
  };

  const handleRemoveLine = (index: number) => {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  // Calculations (Decimal.js)
  const subtotalDec = useMemo(() => {
    return round2(
      lines.reduce((acc, l) => {
        const q = safeDec(l.qty);
        const p = safeDec(l.unitPrice);
        if (q.lte(0) || p.lt(0)) return acc;
        return add(acc, round2(mul(q, p)));
      }, new Decimal(0)),
    );
  }, [lines]);

  const discountDec = round2(safeDec(discount));
  const transportDec = round2(safeDec(transportCost));
  const totalDec = Decimal.max(
    0,
    round2(add(sub(subtotalDec, discountDec), transportDec)),
  );
  const totalStr = totalDec.toFixed(2);

  // Cap manually typed paid if grand total drops below it
  const [prevTotalStr, setPrevTotalStr] = useState(totalStr);
  if (totalStr !== prevTotalStr) {
    setPrevTotalStr(totalStr);
    if (paidEdited) {
      const synced = syncPaidOnTotalChange({
        paidEdited: true,
        currentPaid: manualPaid,
        prevTotal: prevTotalStr,
        nextTotal: totalStr,
      });
      if (synced.capped) {
        setManualPaid(synced.paid);
        setCappedNote(synced.cappedNote);
      }
    }
  }

  // When not manually edited, paid always stays in sync with grand total
  const paid = paidEdited
    ? manualPaid
    : totalDec.gt(0)
      ? totalStr
      : "";
  const paidDec = round2(safeDec(paid));
  const dueDec = Decimal.max(0, round2(sub(totalDec, paidDec)));

  const handlePaidChange = (value: string) => {
    setPaidEdited(true);
    setManualPaid(value);
    setCappedNote(null);
  };

  const handleFullBill = () => {
    setPaidEdited(false);
    setManualPaid("");
    setCappedNote(null);
  };

  const selectedSupplier = suppliers.find((s) => s.id === supplierId);
  const selectedAccount = accounts.find((a) => a.id === accountId);

  const accountWillGoNegative = Boolean(
    selectedAccount &&
      paidDec.gt(0) &&
      sub(selectedAccount.balance, paidDec).lt(0),
  );

  const validateBeforeSubmit = (targetStatus: "DRAFT" | "POSTED"): string | null => {
    if (!supplierId) return "সাপ্লায়ার নির্বাচন করুন";
    if (!date) return "তারিখ নির্বাচন করুন";
    if (lines.length === 0) return "কমপক্ষে একটি প্রোডাক্ট যোগ করুন";

    for (const line of lines) {
      const product = productsById.get(line.productId);
      const unit = product?.units.find((u) => u.unitId === line.unitId);
      if (!product || !unit) return "প্রোডাক্ট বা ইউনিট সঠিক নয়";
      try {
        validateQty(line.qty, unit);
      } catch (err) {
        return err instanceof Error ? err.message : "পরিমাণ সঠিক নয়";
      }
      const p = safeDec(line.unitPrice);
      if (line.unitPrice.trim() === "" || p.lt(0)) {
        return `"${product.nameBn || product.name}" এর সঠিক দর দিন`;
      }
    }

    if (discountDec.gt(subtotalDec)) {
      return "ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না";
    }
    if (paidDec.gt(totalDec)) {
      return "পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না";
    }
    if (paidDec.gt(0) && !accountId && targetStatus === "POSTED") {
      return "পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন";
    }
    return null;
  };

  const handleSave = (targetStatus: "DRAFT" | "POSTED") => {
    const err = validateBeforeSubmit(targetStatus);
    if (err) {
      toast.error(err);
      return;
    }

    setSubmittingStatus(targetStatus);
    startTransition(async () => {
      const payload = {
        supplierId,
        date,
        supplierMemoNo,
        items: lines.map((l) => ({
          productId: l.productId,
          unitId: l.unitId,
          qty: l.qty.trim(),
          unitPrice: l.unitPrice.trim(),
        })),
        discount: discount.trim() || "0",
        transportCost: transportCost.trim() || "0",
        paid: paid.trim() || "0",
        accountId: paidDec.gt(0) ? accountId : "",
        note,
        status: targetStatus,
      };

      const result =
        mode === "edit" && draft
          ? await updateDraftPurchaseAction(draft.id, payload)
          : await createPurchaseAction(payload);

      setSubmittingStatus(null);

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(
        targetStatus === "POSTED"
          ? `ক্রয় ${result.invoiceNo ?? ""} সফলভাবে পোস্ট হয়েছে`
          : `খসড়া ${result.invoiceNo ?? ""} সংরক্ষণ করা হয়েছে`,
      );
      router.push(result.id ? `/purchases/${result.id}` : "/purchases");
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={mode === "edit" && draft ? `/purchases/${draft.id}` : "/purchases"}
            aria-label="ফিরে যান"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {mode === "edit" ? "খসড়া ক্রয় সম্পাদনা" : "নতুন ক্রয়"}
              </h1>
              <Badge variant="outline" className="tabular-nums text-xs">
                {draft ? draft.invoiceNo : "অটো: PUR-YYYYMM-XXXX"}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              সাপ্লায়ার থেকে পণ্য ক্রয় ও স্টক ইন
            </p>
          </div>
        </div>
      </div>

      {/* Purchase Info */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">ক্রয়ের তথ্য</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          {/* Searchable Supplier Select + Quick Add */}
          <div className="space-y-1.5">
            <Label>সাপ্লায়ার *</Label>
            <div className="flex gap-1.5">
              <Popover
                open={supplierPopoverOpen}
                onOpenChange={setSupplierPopoverOpen}
              >
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      className="flex-1 justify-between font-normal"
                      disabled={isPending}
                    />
                  }
                >
                  <span className="truncate">
                    {selectedSupplier
                      ? selectedSupplier.name
                      : "সাপ্লায়ার নির্বাচন করুন"}
                  </span>
                  <ChevronsUpDown className="ml-1 size-4 shrink-0 opacity-50" />
                </PopoverTrigger>
                <PopoverContent className="w-72 p-2" align="start">
                  <Input
                    value={supplierQuery}
                    onChange={(e) => setSupplierQuery(e.target.value)}
                    placeholder="সাপ্লায়ার খুঁজুন..."
                    className="mb-2 h-8"
                    autoFocus
                  />
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {filteredSuppliers.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        কোনো সাপ্লায়ার পাওয়া যায়নি
                      </p>
                    ) : (
                      filteredSuppliers.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setSupplierId(s.id);
                            setSupplierPopoverOpen(false);
                            setSupplierQuery("");
                          }}
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">{s.name}</p>
                            {s.phone && (
                              <p className="text-xs text-muted-foreground">
                                {s.phone}
                              </p>
                            )}
                          </div>
                          {s.id === supplierId && (
                            <Check className="size-4 shrink-0 text-primary" />
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              <QuickSupplier
                onCreated={(newSup) => {
                  setSuppliers((prev) => [newSup, ...prev]);
                  setSupplierId(newSup.id);
                }}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pur-date">তারিখ *</Label>
            <Input
              id="pur-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isPending}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pur-memo">সাপ্লায়ারের মেমো নং (ঐচ্ছিক)</Label>
            <Input
              id="pur-memo"
              value={supplierMemoNo}
              onChange={(e) => setSupplierMemoNo(e.target.value)}
              placeholder="যেমন: CH-1042"
              disabled={isPending}
            />
          </div>
        </CardContent>
      </Card>

      {/* Product Search & Line Items */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">প্রোডাক্ট তালিকা</CardTitle>
          <CardDescription>
            নাম, SKU বা বারকোড লিখে Enter চাপুন — একই প্রোডাক্ট ও ইউনিট দুবার যোগ করলে একটি লাইনে একত্র হবে।
          </CardDescription>

          <div className="relative mt-2">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchInputRef}
              value={productQuery}
              onChange={(e) => {
                setProductQuery(e.target.value);
                setProductListOpen(true);
                setHighlightedIdx(0);
              }}
              onFocus={() => setProductListOpen(true)}
              onBlur={() => {
                setTimeout(() => setProductListOpen(false), 180);
              }}
              onKeyDown={handleProductSearchKeyDown}
              placeholder="প্রোডাক্ট খুঁজুন (নাম / বাংলা নাম / SKU / বারকোড)..."
              className="pl-8"
              disabled={isPending}
            />

            {productListOpen && filteredProducts.length > 0 && (
              <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
                {filteredProducts.map((p, idx) => (
                  <button
                    key={p.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      addProductLine(p);
                    }}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm ${
                      idx === highlightedIdx
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {p.nameBn || p.name}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {p.sku}
                        {p.nameBn ? ` • ${p.name}` : ""}
                      </p>
                    </div>
                    <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                      স্টক: {p.stockDisplay}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </CardHeader>

        <CardContent>
          {lines.length === 0 ? (
            <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              উপরের সার্চ বক্স থেকে প্রোডাক্ট যোগ করুন
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="min-w-[200px]">প্রোডাক্ট</TableHead>
                    <TableHead className="w-36">ইউনিট</TableHead>
                    <TableHead className="w-28">পরিমাণ</TableHead>
                    <TableHead className="w-32">দর (৳)</TableHead>
                    <TableHead className="w-32 text-right">মোট (৳)</TableHead>
                    <TableHead className="w-10" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lines.map((line, index) => {
                    const product = productsById.get(line.productId);
                    if (!product) return null;
                    const unit = product.units.find(
                      (u) => u.unitId === line.unitId,
                    );

                    let qtyError: string | null = null;
                    let basePreview: string | null = null;

                    if (unit && line.qty.trim() !== "") {
                      try {
                        const validQ = validateQty(line.qty, unit);
                        const qtyBase = toBase(
                          validQ,
                          unit.factor,
                        ).toDecimalPlaces(3);
                        basePreview = `= ${toBanglaDigits(qtyBase.toString())} ${product.baseUnitNameBn}`;
                      } catch (err) {
                        qtyError =
                          err instanceof Error ? err.message : "পরিমাণ ভুল";
                      }
                    }

                    const lineTotal = round2(
                      mul(safeDec(line.qty), safeDec(line.unitPrice)),
                    );

                    return (
                      <TableRow key={line.key}>
                        <TableCell>
                          <div className="font-medium">
                            {product.nameBn || product.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
                            {basePreview && (
                              <span className="font-medium text-primary">
                                {basePreview}
                              </span>
                            )}
                            <span>বর্তমান স্টক: {product.stockDisplay}</span>
                          </div>
                        </TableCell>

                        <TableCell>
                          <Select
                            value={line.unitId}
                            onValueChange={(val) => {
                              if (val) handleLineUnitChange(index, val);
                            }}
                            disabled={isPending}
                          >
                            <SelectTrigger className="w-full">
                              <span>{unit?.nameBn ?? "ইউনিট"}</span>
                            </SelectTrigger>
                            <SelectContent>
                              {product.units.map((u) => (
                                <SelectItem key={u.unitId} value={u.unitId}>
                                  {u.nameBn} ({u.name})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </TableCell>

                        <TableCell>
                          <Input
                            inputMode="decimal"
                            value={line.qty}
                            onChange={(e) =>
                              handleLineChange(index, "qty", e.target.value)
                            }
                            disabled={isPending}
                            aria-invalid={Boolean(qtyError)}
                            className="h-8"
                          />
                          {qtyError && (
                            <p className="mt-0.5 text-[11px] text-destructive">
                              {qtyError}
                            </p>
                          )}
                        </TableCell>

                        <TableCell>
                          <Input
                            inputMode="decimal"
                            value={line.unitPrice}
                            onChange={(e) =>
                              handleLineChange(
                                index,
                                "unitPrice",
                                e.target.value,
                              )
                            }
                            placeholder="0.00"
                            disabled={isPending}
                            className="h-8"
                          />
                        </TableCell>

                        <TableCell className="text-right tabular-nums text-sm font-medium">
                          {formatBDT(lineTotal)}
                        </TableCell>

                        <TableCell>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => handleRemoveLine(index)}
                            disabled={isPending}
                            aria-label="লাইন মুছুন"
                          >
                            <Trash2 className="size-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Footer Totals & Payment */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">মন্তব্য ও পেমেন্ট</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="pur-paid">পরিশোধের পরিমাণ (৳)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={handleFullBill}
                    disabled={isPending || totalDec.isZero()}
                  >
                    পুরো বিল
                  </Button>
                </div>
                <Input
                  id="pur-paid"
                  inputMode="decimal"
                  value={paid}
                  onChange={(e) => handlePaidChange(e.target.value)}
                  placeholder="0.00"
                  disabled={isPending}
                  className="tabular-nums"
                />
                {paidDec.gt(totalDec) ? (
                  <p className="text-xs text-destructive">
                    পরিশোধ মোট মূল্যের চেয়ে বেশি হতে পারবে না
                  </p>
                ) : totalDec.gt(0) && dueDec.gt(0) ? (
                  <p className="text-xs font-medium text-destructive tabular-nums">
                    বাকি থাকবে {formatBDT(dueDec)}
                  </p>
                ) : totalDec.gt(0) ? (
                  <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                    সম্পূর্ণ পরিশোধ
                  </p>
                ) : null}
                {cappedNote && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    {cappedNote}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="pur-account">পেমেন্ট অ্যাকাউন্ট</Label>
                <Select
                  value={accountId}
                  onValueChange={(val) => {
                    if (val) setAccountId(val);
                  }}
                  disabled={isPending}
                >
                  <SelectTrigger id="pur-account" className="w-full">
                    <span className="truncate">
                      {selectedAccount
                        ? `${selectedAccount.name} (${formatBDT(selectedAccount.balance)})`
                        : "অ্যাকাউন্ট নির্বাচন করুন"}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {accounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.name} ({formatBDT(a.balance)})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {accountWillGoNegative && selectedAccount && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300"
              >
                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                <span>
                  সতর্কতা: এই পেমেন্টের পর &quot;{selectedAccount.name}&quot;
                  অ্যাকাউন্টের ব্যালেন্স নেগেটিভ হয়ে যাবে (বর্তমান ব্যালেন্স:{" "}
                  {formatBDT(selectedAccount.balance)})। তবুও চাইলে সংরক্ষণ করা যাবে।
                </span>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor="pur-note">মন্তব্য (ঐচ্ছিক)</Label>
              <Input
                id="pur-note"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="অতিরিক্ত কোনো নোট থাকলে লিখুন"
                disabled={isPending}
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">হিসাব সারসংক্ষেপ</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">সাবটোটাল</span>
              <span className="tabular-nums font-medium">
                {formatBDT(subtotalDec)}
              </span>
            </div>

            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="pur-discount" className="font-normal text-muted-foreground">
                ছাড় (৳)
              </Label>
              <Input
                id="pur-discount"
                inputMode="decimal"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                placeholder="0.00"
                disabled={isPending}
                className="h-8 w-36 text-right tabular-nums"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="pur-transport" className="font-normal text-muted-foreground">
                পরিবহন / লেবার খরচ (৳)
              </Label>
              <Input
                id="pur-transport"
                inputMode="decimal"
                value={transportCost}
                onChange={(e) => setTransportCost(e.target.value)}
                placeholder="0.00"
                disabled={isPending}
                className="h-8 w-36 text-right tabular-nums"
              />
            </div>

            <div className="flex items-center justify-between border-t pt-2 text-base font-bold">
              <span>সর্বমোট (Grand Total)</span>
              <span className="tabular-nums">{formatBDT(totalDec)}</span>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">পরিশোধ</span>
              <span className="tabular-nums font-medium">{formatBDT(paidDec)}</span>
            </div>

            <div className="flex items-center justify-between text-base font-semibold">
              <span>বাকি (Due)</span>
              <span
                className={
                  dueDec.gt(0) ? "tabular-nums text-destructive" : "tabular-nums"
                }
              >
                {formatBDT(dueDec)}
              </span>
            </div>

            <div className="flex flex-col gap-2 pt-3 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={isPending}
                onClick={() => handleSave("DRAFT")}
              >
                {isPending && submittingStatus === "DRAFT" ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    খসড়া সেভ হচ্ছে...
                  </>
                ) : (
                  "খসড়া সেভ"
                )}
              </Button>
              <Button
                type="button"
                disabled={isPending}
                onClick={() => handleSave("POSTED")}
              >
                {isPending && submittingStatus === "POSTED" ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    পোস্ট হচ্ছে...
                  </>
                ) : (
                  "সেভ ও পোস্ট"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
