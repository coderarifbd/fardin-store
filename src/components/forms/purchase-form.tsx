"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Info,
  Loader2,
  Minus,
  Plus,
  ScanBarcode,
  Tag,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import {
  createPurchaseAction,
  editPostedPurchaseAction,
  updateDraftPurchaseAction,
} from "@/actions/purchase";
import { QuickSupplier } from "@/components/forms/quick-supplier";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HighlightedText } from "@/components/ui/highlighted-text";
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
import {
  add,
  formatBDT,
  formatBDTBn,
  mul,
  round2,
  sub,
  toBanglaDigits,
  toDec,
} from "@/lib/money";
import { syncPaidOnTotalChange } from "@/lib/paid-sync";
import {
  applyMarkupAndRound,
  computeProfitPctOverCost,
  computePurchaseLinesLandedCost,
  computeUnitLandedCost,
} from "@/lib/purchase-pricing";
import { rankEntityMatches, rankProductMatches } from "@/lib/search-utils";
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
  mode: "create" | "edit" | "edit-posted";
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
  const isPostedEdit = mode === "edit-posted";
  const [isPending, startTransition] = useTransition();
  const [submittingStatus, setSubmittingStatus] = useState<
    "DRAFT" | "POSTED" | null
  >(null);
  const [editReason, setEditReason] = useState("");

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
  const allocatedLaterDec = useMemo(
    () => (isPostedEdit && draft ? round2(draft.allocatedLater) : new Decimal(0)),
    [isPostedEdit, draft],
  );
  // If editing a draft with an intentional partial payment (due > 0) or editing a posted purchase, start with manual mode
  const [paidEdited, setPaidEdited] = useState<boolean>(() =>
    Boolean(draft && (isPostedEdit || toDec(draft.due).gt(0))),
  );
  const [manualPaid, setManualPaid] = useState<string>(() => {
    if (!draft) return "";
    if (isPostedEdit) return toDec(draft.initialPaid).gt(0) ? draft.initialPaid : "";
    return toDec(draft.due).gt(0) ? draft.paid : "";
  });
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

  // Per-unit sale price edits keyed by `${productId}::${unitId}` (only changed/filled entries sent on POST)
  const [salePriceOverrides, setSalePriceOverrides] = useState<
    Record<string, string>
  >({});
  // Collapsible state per line key (undefined => auto-expanded if product has no sale price yet)
  const [pricePanelOpen, setPricePanelOpen] = useState<Record<string, boolean>>(
    {},
  );

  // Keyboard-friendly smart product search (250ms debounce, max 20)
  const [productQuery, setProductQuery] = useState("");
  const [remoteSearchState, setRemoteSearchState] = useState<{
    query: string;
    results: PurchaseFormProductOption[];
  } | null>(null);
  const [extraProducts, setExtraProducts] = useState<
    Record<string, PurchaseFormProductOption>
  >({});
  const [productListOpen, setProductListOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const productsById = useMemo(() => {
    const map = new Map<string, PurchaseFormProductOption>();
    for (const p of Object.values(extraProducts)) {
      map.set(p.id, p);
    }
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [extraProducts, products]);

  const mergeFetchedProducts = useCallback(
    (fetched: PurchaseFormProductOption[]) => {
      if (fetched.length === 0) return;
      setExtraProducts((prev) => {
        const next = { ...prev };
        for (const p of fetched) {
          next[p.id] = p;
        }
        return next;
      });
    },
    [],
  );

  useEffect(() => {
    const q = productQuery.trim();
    if (!q) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/products/search?mode=purchase&q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          products?: PurchaseFormProductOption[];
        };
        const found = data.products ?? [];
        mergeFetchedProducts(found);
        setRemoteSearchState({ query: q, results: found });
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setRemoteSearchState(null);
        }
      }
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [productQuery, mergeFetchedProducts]);

  const filteredSuppliers = useMemo(() => {
    const q = supplierQuery.trim();
    if (!q) return suppliers;
    return rankEntityMatches(
      suppliers,
      (s) => ({
        primary: s.name,
        code: s.phone,
      }),
      q,
    ).slice(0, 30);
  }, [suppliers, supplierQuery]);

  const trimmedProductQuery = productQuery.trim();
  const localFilteredProducts = useMemo(() => {
    if (!trimmedProductQuery) return products.slice(0, 20);
    return rankProductMatches(
      Array.from(productsById.values()),
      trimmedProductQuery,
      20,
    );
  }, [products, productsById, trimmedProductQuery]);

  const filteredProducts = useMemo(() => {
    if (!trimmedProductQuery) return localFilteredProducts;
    if (remoteSearchState?.query === trimmedProductQuery) {
      return remoteSearchState.results;
    }
    return localFilteredProducts;
  }, [trimmedProductQuery, remoteSearchState, localFilteredProducts]);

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

  const handleProductSearchKeyDown = async (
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
      const rawQ = productQuery.trim();
      const q = rawQ.toLowerCase();
      if (!q) return;
      // Exact barcode/SKU match first
      for (const p of productsById.values()) {
        if (
          p.sku.toLowerCase() === q ||
          (p.barcode && p.barcode.toLowerCase() === q)
        ) {
          addProductLine(p);
          return;
        }
      }
      const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
      if (target) {
        addProductLine(target);
        return;
      }
      // Immediate server lookup if user hit Enter before debounce fired
      try {
        const res = await fetch(
          `/api/products/search?mode=purchase&q=${encodeURIComponent(rawQ)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          products?: PurchaseFormProductOption[];
        };
        const found = data.products ?? [];
        mergeFetchedProducts(found);
        if (found[0]) {
          addProductLine(found[0]);
        }
      } catch {
        // Ignore network errors
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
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

  const stepLineQty = (index: number, delta: 1 | -1) => {
    setLines((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const nextQty = add(safeDec(target.qty), delta);
      if (nextQty.lte(0)) return prev;
      const next = [...prev];
      next[index] = { ...target, qty: nextQty.toString() };
      return next;
    });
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

  // Live per-line landed costPerBase (including proportional discount & transport cost)
  const lineLandedCosts = useMemo(() => {
    return computePurchaseLinesLandedCost({
      lines: lines.map((l) => {
        const prod = productsById.get(l.productId);
        const u = prod?.units.find((x) => x.unitId === l.unitId);
        return {
          qty: l.qty,
          factor: u?.factor ?? "1",
          unitPrice: l.unitPrice,
        };
      }),
      discount,
      transportCost,
    });
  }, [lines, productsById, discount, transportCost]);

  const handleSalePriceChange = (
    productId: string,
    unitId: string,
    value: string,
  ) => {
    setSalePriceOverrides((prev) => ({
      ...prev,
      [`${productId}::${unitId}`]: value,
    }));
  };

  const handleApplyQuickMarkup = (
    product: PurchaseFormProductOption,
    costPerBase: Decimal,
    markupPct: number,
  ) => {
    if (costPerBase.lte(0)) {
      toast.error("আগে এই পণ্যের ক্রয় দর দিন");
      return;
    }
    setSalePriceOverrides((prev) => {
      const next = { ...prev };
      for (const u of product.units) {
        const unitLanded = computeUnitLandedCost(costPerBase, u.factor);
        const suggested = applyMarkupAndRound(unitLanded, markupPct);
        next[`${product.id}::${u.unitId}`] = suggested.toFixed(0);
      }
      return next;
    });
  };

  const collectChangedSalePriceUpdates = () => {
    const productIdsInLines = new Set(lines.map((l) => l.productId));
    const updates: Array<{
      productId: string;
      unitId: string;
      salePrice: string;
    }> = [];

    for (const pid of productIdsInLines) {
      const product = productsById.get(pid);
      if (!product) continue;
      for (const u of product.units) {
        const key = `${pid}::${u.unitId}`;
        if (!(key in salePriceOverrides)) continue;
        const raw = (salePriceOverrides[key] ?? "").trim();
        if (!raw) continue;
        const nextVal = round2(safeDec(raw)).toFixed(2);
        const origVal = u.salePrice ? round2(u.salePrice).toFixed(2) : null;
        if (nextVal !== origVal) {
          updates.push({ productId: pid, unitId: u.unitId, salePrice: nextVal });
        }
      }
    }
    return updates;
  };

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

  // When not manually edited, paid always stays in sync with remaining bill (total - allocatedLater)
  const payableAtPurchaseDec = Decimal.max(
    0,
    round2(sub(totalDec, allocatedLaterDec)),
  );
  const paid = paidEdited
    ? manualPaid
    : payableAtPurchaseDec.gt(0)
      ? payableAtPurchaseDec.toFixed(2)
      : "";
  const paidDec = round2(safeDec(paid));
  const totalPaidWithAllocDec = round2(add(paidDec, allocatedLaterDec));
  const dueDec = Decimal.max(0, round2(sub(totalDec, totalPaidWithAllocDec)));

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
    if (isPostedEdit && allocatedLaterDec.gt(0) && totalDec.lt(allocatedLaterDec)) {
      return `এই ক্রয়ে ইতিমধ্যে ${formatBDT(allocatedLaterDec)} পরিশোধ হয়েছে; নতুন বিল তার চেয়ে কম হতে পারবে না`;
    }
    if (totalPaidWithAllocDec.gt(totalDec)) {
      return "পরিশোধের পরিমাণ মোট মূল্যের চেয়ে বেশি হতে পারবে না";
    }
    if (paidDec.gt(0) && !accountId && targetStatus === "POSTED") {
      return "পেমেন্টের জন্য একটি অ্যাকাউন্ট নির্বাচন করুন";
    }
    if (isPostedEdit && editReason.trim().length < 2) {
      return "সংশোধনের কারণ লিখুন";
    }
    if (targetStatus === "POSTED" || isPostedEdit) {
      const productIdsInLines = new Set(lines.map((l) => l.productId));
      for (const pid of productIdsInLines) {
        const product = productsById.get(pid);
        if (!product) continue;
        for (const u of product.units) {
          const key = `${pid}::${u.unitId}`;
          if (!(key in salePriceOverrides)) continue;
          const raw = (salePriceOverrides[key] ?? "").trim();
          if (!raw) continue;
          try {
            const d = new Decimal(raw);
            if (!d.isFinite() || d.lt(0)) {
              return `"${product.nameBn || product.name}" (${u.nameBn}) এর বিক্রয় মূল্য সঠিক নয়`;
            }
          } catch {
            return `"${product.nameBn || product.name}" (${u.nameBn}) এর বিক্রয় মূল্য সঠিক নয়`;
          }
        }
      }
    }
    return null;
  };

  const handleSave = (targetStatus: "DRAFT" | "POSTED") => {
    const err = validateBeforeSubmit(targetStatus);
    if (err) {
      toast.error(err);
      return;
    }

    const salePriceUpdates =
      targetStatus === "POSTED" || isPostedEdit
        ? collectChangedSalePriceUpdates()
        : undefined;

    setSubmittingStatus(targetStatus);
    startTransition(async () => {
      const result =
        isPostedEdit && draft
          ? await editPostedPurchaseAction({
              id: draft.id,
              supplierId,
              date,
              supplierMemoNo,
              items: lines.map((l) => ({
                productId: l.productId,
                unitId: l.unitId,
                qty: l.qty.trim(),
                unitPrice: l.unitPrice.trim(),
              })),
              salePriceUpdates,
              discount: discount.trim() || "0",
              transportCost: transportCost.trim() || "0",
              paid: paid.trim() || "0",
              accountId: paidDec.gt(0) ? accountId : "",
              note,
              reason: editReason.trim(),
            })
          : mode === "edit" && draft
            ? await updateDraftPurchaseAction(draft.id, {
                supplierId,
                date,
                supplierMemoNo,
                items: lines.map((l) => ({
                  productId: l.productId,
                  unitId: l.unitId,
                  qty: l.qty.trim(),
                  unitPrice: l.unitPrice.trim(),
                })),
                salePriceUpdates,
                discount: discount.trim() || "0",
                transportCost: transportCost.trim() || "0",
                paid: paid.trim() || "0",
                accountId: paidDec.gt(0) ? accountId : "",
                note,
                status: targetStatus,
              })
            : await createPurchaseAction({
                supplierId,
                date,
                supplierMemoNo,
                items: lines.map((l) => ({
                  productId: l.productId,
                  unitId: l.unitId,
                  qty: l.qty.trim(),
                  unitPrice: l.unitPrice.trim(),
                })),
                salePriceUpdates,
                discount: discount.trim() || "0",
                transportCost: transportCost.trim() || "0",
                paid: paid.trim() || "0",
                accountId: paidDec.gt(0) ? accountId : "",
                note,
                status: targetStatus,
              });

      setSubmittingStatus(null);

      if (result.error) {
        toast.error(result.error);
        return;
      }

      toast.success(
        isPostedEdit
          ? `ক্রয় ${result.invoiceNo ?? ""} সংশোধন করা হয়েছে`
          : targetStatus === "POSTED"
            ? `ক্রয় ${result.invoiceNo ?? ""} সফলভাবে পোস্ট হয়েছে`
            : `খসড়া ${result.invoiceNo ?? ""} সংরক্ষণ করা হয়েছে`,
      );
      router.push(result.id ? `/purchases/${result.id}` : "/purchases");
      router.refresh();
    });
  };

  return (
    <div className="space-y-5 pb-24 md:pb-0">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2">
          <LinkButton
            variant="ghost"
            size="icon"
            href={draft ? `/purchases/${draft.id}` : "/purchases"}
            aria-label="ফিরে যান"
          >
            <ArrowLeft className="size-4" />
          </LinkButton>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">
                {isPostedEdit
                  ? "পোস্টেড ক্রয় সংশোধন"
                  : mode === "edit"
                    ? "খসড়া ক্রয় সম্পাদনা"
                    : "নতুন ক্রয়"}
              </h1>
              <Badge variant="outline" className="tabular-nums text-xs">
                {draft ? draft.invoiceNo : "অটো: PUR-YYYYMM-XXXX"}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {isPostedEdit
                ? "পূর্বের স্টক ও পেমেন্ট রিভার্স করে নতুন সংস্করণ সংরক্ষণ করা হবে"
                : "সাপ্লায়ার থেকে পণ্য ক্রয় ও স্টক ইন"}
            </p>
          </div>
        </div>
      </div>

      {isPostedEdit && (
        <div
          role="note"
          className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <Info className="mt-0.5 size-4 shrink-0" />
          <div className="space-y-1">
            <p>
              <strong>নোট:</strong> গড় ক্রয়মূল্য (avgCost) এখন থেকে নতুনভাবে
              হিসাব হবে; ইতিমধ্যে সম্পন্ন বিক্রয়ের খরচ পূর্বের মতোই থাকবে।
            </p>
            {allocatedLaterDec.gt(0) && (
              <p>
                এই ক্রয়ে পরবর্তীতে সাপ্লায়ার পরিশোধ হয়েছে:{" "}
                <strong className="tabular-nums">
                  {formatBDT(allocatedLaterDec)}
                </strong>
              </p>
            )}
          </div>
        </div>
      )}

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
                <PopoverContent className="w-[min(19rem,calc(100vw-2rem))] p-2" align="start">
                  <SearchInput
                    value={supplierQuery}
                    onValueChange={setSupplierQuery}
                    placeholder="নাম বা ফোন…"
                    containerClassName="mb-2"
                    autoFocus
                  />
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {filteredSuppliers.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        {supplierQuery.trim()
                          ? `কোনো ফলাফল নেই — “${supplierQuery.trim()}”`
                          : "কোনো সাপ্লায়ার পাওয়া যায়নি"}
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
                          className="flex min-h-11 w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-sm hover:bg-accent"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              <HighlightedText
                                text={s.name}
                                query={supplierQuery}
                              />
                            </p>
                            {s.phone && (
                              <p className="text-xs text-muted-foreground">
                                <HighlightedText
                                  text={s.phone}
                                  query={supplierQuery}
                                />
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
            <SearchInput
              ref={searchInputRef}
              value={productQuery}
              onValueChange={(next) => {
                setProductQuery(next);
                setProductListOpen(true);
                setHighlightedIdx(0);
                if (next.trim() === "") {
                  setRemoteSearchState(null);
                }
              }}
              onFocus={() => setProductListOpen(true)}
              onBlur={() => {
                setTimeout(() => setProductListOpen(false), 180);
              }}
              onKeyDown={handleProductSearchKeyDown}
              placeholder="পণ্য খুঁজুন…"
              hintIcon={<ScanBarcode className="size-4" />}
              hintTooltip="বারকোড স্ক্যান করে Enter চাপুন"
              disabled={isPending}
            />

            {productListOpen &&
              (filteredProducts.length > 0 || trimmedProductQuery !== "") && (
                <div className="absolute z-30 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
                  {filteredProducts.length === 0 ? (
                    <p className="py-5 text-center text-sm text-muted-foreground">
                      কোনো ফলাফল নেই — “{trimmedProductQuery}”
                    </p>
                  ) : (
                    filteredProducts.map((p, idx) => (
                      <button
                        key={p.id}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          addProductLine(p);
                        }}
                        className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm ${
                          idx === highlightedIdx
                            ? "bg-accent text-accent-foreground"
                            : "hover:bg-muted"
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="line-clamp-2 break-words font-medium leading-snug">
                            <HighlightedText
                              text={p.nameBn || p.name}
                              query={productQuery}
                            />
                          </p>
                          <p className="truncate text-xs text-muted-foreground">
                            <HighlightedText text={p.sku} query={productQuery} />
                            {p.nameBn && (
                              <>
                                {" · "}
                                <HighlightedText
                                  text={p.name}
                                  query={productQuery}
                                />
                              </>
                            )}
                            {p.brandName && (
                              <>
                                {" · ব্র্যান্ড: "}
                                <HighlightedText
                                  text={p.brandName}
                                  query={productQuery}
                                />
                              </>
                            )}
                          </p>
                        </div>
                        <span className="ml-2 shrink-0 text-xs text-muted-foreground">
                          স্টক: {p.stockDisplay}
                        </span>
                      </button>
                    ))
                  )}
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
            <>
              {/* Mobile Purchase Line Cards (< md) */}
              <div className="space-y-3 md:hidden">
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
                      const qtyBase = toBase(validQ, unit.factor).toDecimalPlaces(3);
                      basePreview = `= ${toBanglaDigits(qtyBase.toString())} ${product.baseUnitNameBn}`;
                    } catch (err) {
                      qtyError =
                        err instanceof Error ? err.message : "পরিমাণ ভুল";
                    }
                  }

                  const lineTotal = round2(
                    mul(safeDec(line.qty), safeDec(line.unitPrice)),
                  );
                  const landedInfo = lineLandedCosts[index];
                  const landedCostPerBase =
                    landedInfo?.costPerBase ?? new Decimal(0);
                  const hasNoSalePriceYet = product.units.every(
                    (u) => !u.salePrice,
                  );
                  const isPriceOpen =
                    pricePanelOpen[line.key] ?? hasNoSalePriceYet;

                  return (
                    <div
                      key={line.key}
                      className="space-y-2.5 rounded-lg border bg-muted/20 p-3"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 break-words text-sm font-semibold leading-snug">
                            {product.nameBn || product.name}
                          </p>
                          <p className="mt-0.5 text-xs text-muted-foreground">
                            {basePreview && (
                              <span className="mr-2 font-medium text-primary">
                                {basePreview}
                              </span>
                            )}
                            স্টক: {product.stockDisplay}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="size-10 shrink-0 -mr-1.5 -mt-1"
                          onClick={() => handleRemoveLine(index)}
                          disabled={isPending}
                          aria-label="লাইন মুছুন"
                        >
                          <Trash2 className="size-4 text-destructive" />
                        </Button>
                      </div>

                      {/* Row 1: Unit + Qty Stepper */}
                      <div className="flex items-end gap-2">
                        <div className="min-w-0 flex-1">
                          <Label className="text-xs text-muted-foreground">
                            ইউনিট
                          </Label>
                          <Select
                            value={line.unitId}
                            onValueChange={(val) => {
                              if (val) handleLineUnitChange(index, val);
                            }}
                            disabled={isPending}
                          >
                            <SelectTrigger className="h-10 w-full">
                              <span className="truncate">
                                {unit?.nameBn ?? "ইউনিট"}
                              </span>
                            </SelectTrigger>
                            <SelectContent>
                              {product.units.map((u) => (
                                <SelectItem key={u.unitId} value={u.unitId}>
                                  {u.nameBn} ({u.name})
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        <div className="shrink-0">
                          <Label className="text-xs text-muted-foreground">
                            পরিমাণ
                          </Label>
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-10 shrink-0"
                              onClick={() => stepLineQty(index, -1)}
                              disabled={isPending || safeDec(line.qty).lte(1)}
                              aria-label="পরিমাণ কমান"
                            >
                              <Minus className="size-4" />
                            </Button>
                            <Input
                              inputMode="decimal"
                              value={line.qty}
                              onChange={(e) =>
                                handleLineChange(index, "qty", e.target.value)
                              }
                              disabled={isPending}
                              aria-invalid={Boolean(qtyError)}
                              className="h-10 w-16 text-center tabular-nums"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="size-10 shrink-0"
                              onClick={() => stepLineQty(index, 1)}
                              disabled={isPending}
                              aria-label="পরিমাণ বাড়ান"
                            >
                              <Plus className="size-4" />
                            </Button>
                          </div>
                        </div>
                      </div>

                      {qtyError && (
                        <p className="text-xs text-destructive">{qtyError}</p>
                      )}

                      {/* Row 2: Price + Line Total */}
                      <div className="flex items-end justify-between gap-3">
                        <div className="flex-1">
                          <Label className="text-xs text-muted-foreground">
                            ক্রয় দর (৳)
                          </Label>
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
                            className="h-10 tabular-nums"
                          />
                        </div>
                        <div className="text-right">
                          <span className="block text-xs text-muted-foreground">
                            মোট
                          </span>
                          <span className="inline-block py-2 text-base font-bold whitespace-nowrap tabular-nums">
                            {formatBDT(lineTotal)}
                          </span>
                        </div>
                      </div>

                      {/* Collapsible Sale Price Editor on Mobile */}
                      <div className="border-t pt-2">
                        <button
                          type="button"
                          onClick={() =>
                            setPricePanelOpen((prev) => ({
                              ...prev,
                              [line.key]: !isPriceOpen,
                            }))
                          }
                          className="flex w-full items-center justify-between py-1 text-xs font-medium text-muted-foreground"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {isPriceOpen ? (
                              <ChevronDown className="size-3.5" />
                            ) : (
                              <ChevronRight className="size-3.5" />
                            )}
                            <Tag className="size-3" />
                            বিক্রয় মূল্য সেট করুন
                          </span>
                          {hasNoSalePriceYet && (
                            <Badge
                              variant="outline"
                              className="h-4 border-amber-500 px-1.5 text-[10px] text-amber-700"
                            >
                              সেট নেই
                            </Badge>
                          )}
                        </button>

                        {isPriceOpen && (
                          <div className="mt-2 space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs text-muted-foreground">
                                দ্রুত লাভ:
                              </span>
                              {[10, 15, 20].map((pct) => (
                                <Button
                                  key={pct}
                                  type="button"
                                  variant="outline"
                                  size="xs"
                                  disabled={
                                    isPending || landedCostPerBase.lte(0)
                                  }
                                  onClick={() =>
                                    handleApplyQuickMarkup(
                                      product,
                                      landedCostPerBase,
                                      pct,
                                    )
                                  }
                                  className="h-8 px-2.5 text-xs tabular-nums"
                                >
                                  +{toBanglaDigits(String(pct))}%
                                </Button>
                              ))}
                            </div>

                            {product.units.map((u) => {
                              const key = `${product.id}::${u.unitId}`;
                              const currentVal =
                                key in salePriceOverrides
                                  ? (salePriceOverrides[key] ?? "")
                                  : u.salePrice
                                    ? toDec(u.salePrice).toString()
                                    : "";
                              const unitLandedCost = computeUnitLandedCost(
                                landedCostPerBase,
                                u.factor,
                              );
                              const hasSaleInput = currentVal.trim() !== "";
                              const saleDec = safeDec(currentVal);
                              const profitPct = hasSaleInput
                                ? computeProfitPctOverCost(
                                    saleDec,
                                    unitLandedCost,
                                  )
                                : null;
                              const isBelowCost =
                                hasSaleInput &&
                                unitLandedCost.gt(0) &&
                                saleDec.lt(unitLandedCost);

                              return (
                                <div
                                  key={u.unitId}
                                  className="space-y-1 rounded-md border bg-background p-2.5 text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium">
                                      {u.nameBn} (৳)
                                    </span>
                                    <Input
                                      inputMode="decimal"
                                      value={currentVal}
                                      onChange={(e) =>
                                        handleSalePriceChange(
                                          product.id,
                                          u.unitId,
                                          e.target.value,
                                        )
                                      }
                                      placeholder="0"
                                      disabled={isPending}
                                      className="h-9 w-28 text-right tabular-nums"
                                    />
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                                    <span className="text-muted-foreground">
                                      ক্রয়: {formatBDTBn(unitLandedCost)}
                                    </span>
                                    {profitPct !== null && (
                                      <span
                                        className={
                                          isBelowCost
                                            ? "font-medium text-destructive"
                                            : "font-medium text-emerald-700 dark:text-emerald-400"
                                        }
                                      >
                                        · লাভ {toBanglaDigits(profitPct.toFixed(1))}%
                                      </span>
                                    )}
                                    {isBelowCost && (
                                      <span className="font-medium text-destructive">
                                        · ক্রয়মূল্যের চেয়ে কম
                                      </span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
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

                    const landedInfo = lineLandedCosts[index];
                    const landedCostPerBase =
                      landedInfo?.costPerBase ?? new Decimal(0);
                    const hasNoSalePriceYet = product.units.every(
                      (u) => !u.salePrice,
                    );
                    const isPriceOpen =
                      pricePanelOpen[line.key] ?? hasNoSalePriceYet;

                    const hasEditedPrice = product.units.some((u) => {
                      const k = `${product.id}::${u.unitId}`;
                      if (!(k in salePriceOverrides)) return false;
                      const raw = (salePriceOverrides[k] ?? "").trim();
                      if (!raw) return false;
                      const orig = u.salePrice
                        ? round2(u.salePrice).toFixed(2)
                        : null;
                      return round2(safeDec(raw)).toFixed(2) !== orig;
                    });

                    return (
                      <Fragment key={line.key}>
                        <TableRow className="border-b-0">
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

                        {/* Compact collapsible Sale Price editor under each purchase line */}
                        <TableRow className="bg-muted/20 hover:bg-muted/25">
                          <TableCell colSpan={6} className="py-2 px-3">
                            <div className="space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPricePanelOpen((prev) => ({
                                      ...prev,
                                      [line.key]: !isPriceOpen,
                                    }))
                                  }
                                  className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
                                >
                                  {isPriceOpen ? (
                                    <ChevronDown className="size-3.5" />
                                  ) : (
                                    <ChevronRight className="size-3.5" />
                                  )}
                                  <Tag className="size-3" />
                                  <span>বিক্রয় মূল্য</span>
                                  {hasNoSalePriceYet && !hasEditedPrice && (
                                    <Badge
                                      variant="outline"
                                      className="h-4 border-amber-500 px-1.5 text-[10px] text-amber-700 dark:text-amber-400"
                                    >
                                      মূল্য সেট নেই
                                    </Badge>
                                  )}
                                  {hasEditedPrice && (
                                    <Badge
                                      variant="secondary"
                                      className="h-4 px-1.5 text-[10px]"
                                    >
                                      পরিবর্তিত
                                    </Badge>
                                  )}
                                  {!isPriceOpen && !hasNoSalePriceYet && (
                                    <span className="ml-1 text-[11px] font-normal text-muted-foreground tabular-nums">
                                      (
                                      {product.units
                                        .map((u) => {
                                          const k = `${product.id}::${u.unitId}`;
                                          const v =
                                            k in salePriceOverrides
                                              ? salePriceOverrides[k]
                                              : (u.salePrice ?? "");
                                          return v
                                            ? `${u.nameBn}: ${formatBDTBn(v)}`
                                            : null;
                                        })
                                        .filter(Boolean)
                                        .join(" · ")}
                                      )
                                    </span>
                                  )}
                                </button>

                                {isPriceOpen && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    <span className="text-[11px] text-muted-foreground mr-0.5">
                                      দ্রুত লাভ:
                                    </span>
                                    {[10, 15, 20].map((pct) => (
                                      <Button
                                        key={pct}
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        disabled={
                                          isPending || landedCostPerBase.lte(0)
                                        }
                                        onClick={() =>
                                          handleApplyQuickMarkup(
                                            product,
                                            landedCostPerBase,
                                            pct,
                                          )
                                        }
                                        className="h-6 px-2 text-[11px] tabular-nums"
                                      >
                                        +{toBanglaDigits(String(pct))}%
                                      </Button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              {isPriceOpen && (
                                <div className="flex flex-wrap gap-3 pt-0.5">
                                  {product.units.map((u) => {
                                    const key = `${product.id}::${u.unitId}`;
                                    const currentVal =
                                      key in salePriceOverrides
                                        ? (salePriceOverrides[key] ?? "")
                                        : u.salePrice
                                          ? toDec(u.salePrice).toString()
                                          : "";
                                    const unitLandedCost = computeUnitLandedCost(
                                      landedCostPerBase,
                                      u.factor,
                                    );
                                    const hasSaleInput =
                                      currentVal.trim() !== "";
                                    const saleDec = safeDec(currentVal);
                                    const profitPct = hasSaleInput
                                      ? computeProfitPctOverCost(
                                          saleDec,
                                          unitLandedCost,
                                        )
                                      : null;
                                    const isBelowCost =
                                      hasSaleInput &&
                                      unitLandedCost.gt(0) &&
                                      saleDec.lt(unitLandedCost);

                                    return (
                                      <div
                                        key={u.unitId}
                                        className="flex flex-wrap items-center gap-2 rounded-md border bg-background px-2.5 py-1.5 text-xs"
                                      >
                                        <span className="font-medium whitespace-nowrap">
                                          {u.nameBn} ৳
                                        </span>
                                        <Input
                                          inputMode="decimal"
                                          value={currentVal}
                                          onChange={(e) =>
                                            handleSalePriceChange(
                                              product.id,
                                              u.unitId,
                                              e.target.value,
                                            )
                                          }
                                          placeholder="0"
                                          disabled={isPending}
                                          aria-label={`${product.nameBn || product.name} ${u.nameBn} বিক্রয় মূল্য`}
                                          className="h-7 w-24 text-right tabular-nums text-xs"
                                        />
                                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                                          <span className="text-muted-foreground">
                                            ক্রয়:{" "}
                                            {formatBDTBn(unitLandedCost)}
                                          </span>
                                          {profitPct !== null && (
                                            <span
                                              className={
                                                isBelowCost
                                                  ? "font-medium text-destructive"
                                                  : "font-medium text-emerald-700 dark:text-emerald-400"
                                              }
                                            >
                                              · লাভ{" "}
                                              {toBanglaDigits(
                                                profitPct.toFixed(1),
                                              )}
                                              %
                                            </span>
                                          )}
                                          {isBelowCost && (
                                            <span className="inline-flex items-center gap-0.5 rounded bg-destructive/10 px-1.5 py-0.5 font-medium text-destructive">
                                              <AlertTriangle className="size-3" />
                                              ক্রয়মূল্যের চেয়ে কম
                                            </span>
                                          )}
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </TableCell>
                        </TableRow>
                      </Fragment>
                    );
                  })}
                </TableBody>
              </Table>
              </div>
            </>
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

            {isPostedEdit && (
              <div className="space-y-1.5 rounded-lg border border-amber-300 bg-amber-50/70 p-3 dark:border-amber-800 dark:bg-amber-950/30">
                <Label htmlFor="pur-edit-reason">সংশোধনের কারণ *</Label>
                <Input
                  id="pur-edit-reason"
                  value={editReason}
                  onChange={(e) => setEditReason(e.target.value)}
                  placeholder="যেমন: পণ্যের দর বা পরিমাণ ঠিক করা"
                  disabled={isPending}
                />
              </div>
            )}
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

            <div className="hidden gap-2 pt-3 md:flex md:justify-end">
              {!isPostedEdit && (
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
              )}
              <Button
                type="button"
                disabled={isPending}
                onClick={() => handleSave("POSTED")}
              >
                {isPending && submittingStatus === "POSTED" ? (
                  <>
                    <Loader2 className="mr-2 size-4 animate-spin" />
                    {isPostedEdit ? "সংশোধন সেভ হচ্ছে..." : "পোস্ট হচ্ছে..."}
                  </>
                ) : isPostedEdit ? (
                  "সংশোধন সেভ করুন"
                ) : (
                  "সেভ ও পোস্ট"
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Mobile Sticky Bottom Save Bar (< md) */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur md:hidden">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">সর্বমোট</p>
            <p className="truncate text-lg font-bold whitespace-nowrap tabular-nums">
              {formatBDT(totalDec)}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {!isPostedEdit && (
              <Button
                type="button"
                variant="outline"
                className="h-11 px-3"
                disabled={isPending}
                onClick={() => handleSave("DRAFT")}
              >
                {isPending && submittingStatus === "DRAFT" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "খসড়া"
                )}
              </Button>
            )}
            <Button
              type="button"
              className="h-11 px-4 font-semibold"
              disabled={isPending}
              onClick={() => handleSave("POSTED")}
            >
              {isPending && submittingStatus === "POSTED" ? (
                <Loader2 className="mr-1.5 size-4 animate-spin" />
              ) : null}
              {isPostedEdit ? "সংশোধন সেভ" : "সেভ ও পোস্ট"}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
