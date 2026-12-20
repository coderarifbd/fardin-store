"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Decimal from "decimal.js";
import {
  AlertCircle,
  Banknote,
  Check,
  CheckCircle2,
  ChevronsUpDown,
  Loader2,
  Plus,
  Printer,
  RotateCcw,
  Search,
  ShoppingCart,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { createSaleAction, editPostedSaleAction } from "@/actions/sale";
import { PartyPaymentDialog } from "@/components/forms/party-payment-dialog";
import { QuickCustomer } from "@/components/forms/quick-customer";
import { SaleMemo, type MemoPrintMode } from "@/components/print/sale-memo";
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
import { HighlightedText } from "@/components/ui/highlighted-text";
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
import type { Role } from "@/generated/prisma/client";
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
import { capPaymentRowsToTotal } from "@/lib/paid-sync";
import { rankProductMatches } from "@/lib/search-utils";
import type {
  CreatedSaleMemoData,
  PosAccountOption,
  PosCustomerOption,
  PosProductOption,
  SaleDetailData,
} from "@/lib/services/sale";
import type { ShopInfo } from "@/lib/services/setting";
import { toBase, validateQty } from "@/lib/units-core";

const STORAGE_KEY = "fardin-pos-cart-v1";

interface CartLine {
  key: string;
  productId: string;
  unitId: string;
  qty: string;
  unitPrice: string;
  discount: string;
}

interface PaymentRow {
  key: string;
  accountId: string;
  amount: string;
}

interface PersistedPosState {
  cart: CartLine[];
  customerId: string;
  invoiceDiscount: string;
  payments: PaymentRow[];
  paidEdited?: boolean;
  note: string;
}

interface PosTerminalProps {
  userRole: Role;
  products: PosProductOption[];
  topProductIds: string[];
  initialCustomers: PosCustomerOption[];
  accounts: PosAccountOption[];
  allowNegativeStock: boolean;
  cashierMaxDiscountPct?: string;
  shop: ShopInfo;
  editSale?: SaleDetailData;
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

export function PosTerminal({
  userRole,
  products,
  topProductIds,
  initialCustomers,
  accounts,
  allowNegativeStock,
  cashierMaxDiscountPct = "5.00",
  shop,
  editSale,
}: PosTerminalProps) {
  const router = useRouter();
  const isCashier = userRole === "CASHIER";
  const isEditMode = Boolean(editSale);
  const [isPending, startTransition] = useTransition();

  const walkInCustomer = useMemo(
    () => initialCustomers.find((c) => c.isWalkIn) ?? initialCustomers[0],
    [initialCustomers],
  );
  const defaultCashAccount = useMemo(
    () => accounts.find((a) => a.type === "CASH") ?? accounts[0],
    [accounts],
  );

  const [customers, setCustomers] =
    useState<PosCustomerOption[]>(initialCustomers);
  const [customerId, setCustomerId] = useState(
    editSale?.customerId ?? walkInCustomer?.id ?? "",
  );
  const [saleDateYmd, setSaleDateYmd] = useState(editSale?.dateYmd ?? "");
  const [editReason, setEditReason] = useState("");
  const [customerOpen, setCustomerOpen] = useState(false);
  const [customerQuery, setCustomerQuery] = useState("");
  const [duePaymentOpen, setDuePaymentOpen] = useState(false);

  const [cart, setCart] = useState<CartLine[]>(() =>
    editSale
      ? editSale.items.map((it, idx) => ({
          key: `edit-${idx}-${it.productId}-${it.unitId}`,
          productId: it.productId,
          unitId: it.unitId,
          qty: it.qty,
          unitPrice: it.unitPrice,
          discount: toDec(it.discount).gt(0) ? it.discount : "",
        }))
      : [],
  );
  const [invoiceDiscount, setInvoiceDiscount] = useState(
    editSale && toDec(editSale.discount).gt(0) ? editSale.discount : "",
  );
  const [payments, setPayments] = useState<PaymentRow[]>(() => {
    if (editSale) {
      if (editSale.payments.length > 0) {
        return editSale.payments.map((p, idx) => ({
          key: `edit-pay-${idx}`,
          accountId: p.accountId,
          amount: p.amount,
        }));
      }
      return defaultCashAccount
        ? [{ key: "pay-0", accountId: defaultCashAccount.id, amount: "" }]
        : [];
    }
    return defaultCashAccount
      ? [{ key: "pay-0", accountId: defaultCashAccount.id, amount: "" }]
      : [];
  });
  const [paidEdited, setPaidEdited] = useState(Boolean(editSale));
  const [cappedNote, setCappedNote] = useState<string | null>(null);
  const [note, setNote] = useState(editSale?.note ?? "");
  const [hydrated, setHydrated] = useState(Boolean(editSale));

  const oldQtyBaseByProduct = useMemo(() => {
    const map = new Map<string, Decimal>();
    if (!editSale) return map;
    for (const it of editSale.items) {
      map.set(it.productId, add(map.get(it.productId) ?? 0, it.qtyBase));
    }
    return map;
  }, [editSale]);

  const allocatedLaterDec = useMemo(
    () => (editSale ? round2(editSale.allocatedLater) : new Decimal(0)),
    [editSale],
  );

  const [searchQuery, setSearchQuery] = useState("");
  const [remoteSearchState, setRemoteSearchState] = useState<{
    query: string;
    results: PosProductOption[];
  } | null>(null);
  const [searchingQuery, setSearchingQuery] = useState<string | null>(null);
  const [extraProducts, setExtraProducts] = useState<
    Record<string, PosProductOption>
  >({});
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const restoredRef = useRef(false);
  const rowCounterRef = useRef(1);
  const nextRowKey = useCallback((prefix: string) => {
    rowCounterRef.current += 1;
    return `${prefix}-${rowCounterRef.current}`;
  }, []);

  const [completedSale, setCompletedSale] =
    useState<CreatedSaleMemoData | null>(null);
  const [printMode, setPrintMode] = useState<MemoPrintMode>(
    shop.defaultPrintSize === "a4" ? "a4" : "thermal",
  );

  // Merge server-fetched search hits with initial props (initial props win on refresh)
  const productsById = useMemo(() => {
    const map = new Map<string, PosProductOption>();
    for (const p of Object.values(extraProducts)) {
      map.set(p.id, p);
    }
    for (const p of products) {
      map.set(p.id, p);
    }
    return map;
  }, [extraProducts, products]);

  const mergeFetchedProducts = useCallback((fetched: PosProductOption[]) => {
    if (fetched.length === 0) return;
    setExtraProducts((prev) => {
      const next = { ...prev };
      for (const p of fetched) {
        next[p.id] = p;
      }
      return next;
    });
  }, []);

  const accountsById = useMemo(
    () => new Map(accounts.map((a) => [a.id, a])),
    [accounts],
  );

  const topProducts = useMemo(
    () =>
      topProductIds
        .map((id) => productsById.get(id))
        .filter((p): p is PosProductOption => Boolean(p)),
    [topProductIds, productsById],
  );

  // Restore cart from localStorage once after mount (skip when editing a posted sale)
  useEffect(() => {
    if (isEditMode || restoredRef.current) return;
    restoredRef.current = true;
    const timer = window.setTimeout(() => {
      try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PersistedPosState>;
          if (Array.isArray(parsed.cart)) {
            const validLines = parsed.cart.filter(
              (l) => l && productsById.has(l.productId),
            );
            if (validLines.length > 0) setCart(validLines);
          }
          if (
            typeof parsed.customerId === "string" &&
            initialCustomers.some((c) => c.id === parsed.customerId)
          ) {
            setCustomerId(parsed.customerId);
          }
          if (typeof parsed.invoiceDiscount === "string") {
            setInvoiceDiscount(parsed.invoiceDiscount);
          }
          if (Array.isArray(parsed.payments) && parsed.payments.length > 0) {
            const validPays = parsed.payments.filter(
              (p) => p && accountsById.has(p.accountId),
            );
            if (validPays.length > 0) setPayments(validPays);
          }
          if (typeof parsed.paidEdited === "boolean") {
            setPaidEdited(parsed.paidEdited);
          }
          if (typeof parsed.note === "string") {
            setNote(parsed.note);
          }
        }
      } catch {
        // Ignore storage errors
      }
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isEditMode, productsById, initialCustomers, accountsById]);

  // Debounced (250ms) indexed server search (limit 20)
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) return;

    const controller = new AbortController();

    const timer = window.setTimeout(async () => {
      setSearchingQuery(q);
      try {
        const res = await fetch(
          `/api/products/search?mode=pos&q=${encodeURIComponent(q)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { products?: PosProductOption[] };
        const found = data.products ?? [];
        mergeFetchedProducts(found);
        setRemoteSearchState({ query: q, results: found });
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          setRemoteSearchState(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearchingQuery((cur) => (cur === q ? null : cur));
        }
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [searchQuery, mergeFetchedProducts]);

  // Persist cart to localStorage (only in normal POS mode)
  useEffect(() => {
    if (isEditMode || !hydrated) return;
    try {
      const payload: PersistedPosState = {
        cart,
        customerId,
        invoiceDiscount,
        payments,
        paidEdited,
        note,
      };
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota/private-mode errors
    }
  }, [isEditMode, hydrated, cart, customerId, invoiceDiscount, payments, paidEdited, note]);

  const localFilteredProducts = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return [];
    return rankProductMatches(Array.from(productsById.values()), q, 20);
  }, [productsById, searchQuery]);

  const trimmedSearch = searchQuery.trim();
  const isSearching =
    trimmedSearch !== "" &&
    (searchingQuery === trimmedSearch ||
      (remoteSearchState?.query !== trimmedSearch &&
        localFilteredProducts.length === 0));

  const filteredProducts = useMemo(() => {
    if (!trimmedSearch) return [];
    if (remoteSearchState?.query === trimmedSearch) {
      return remoteSearchState.results;
    }
    return localFilteredProducts;
  }, [trimmedSearch, remoteSearchState, localFilteredProducts]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone?.toLowerCase().includes(q) ?? false),
    );
  }, [customers, customerQuery]);

  const addProductToCart = useCallback(
    (product: PosProductOption) => {
      const defaultUnit =
        product.units.find((u) => u.isDefaultSale) ??
        product.units.find((u) => u.unitId === product.baseUnitId) ??
        product.units[0];

      if (!defaultUnit) {
        toast.error("এই প্রোডাক্টে কোনো ইউনিট সেট করা নেই");
        return;
      }

      setCart((prev) => {
        const existingIdx = prev.findIndex(
          (l) => l.productId === product.id && l.unitId === defaultUnit.unitId,
        );
        if (existingIdx >= 0) {
          const next = [...prev];
          const existing = next[existingIdx]!;
          next[existingIdx] = {
            ...existing,
            qty: add(safeDec(existing.qty), 1).toString(),
          };
          return next;
        }
        return [
          ...prev,
          {
            key: nextRowKey(`${product.id}-${defaultUnit.unitId}`),
            productId: product.id,
            unitId: defaultUnit.unitId,
            qty: "1",
            unitPrice: defaultUnit.computedSalePrice ?? "0",
            discount: "",
          },
        ];
      });
    },
    [nextRowKey],
  );

  const handleSearchKeyDown = async (
    e: React.KeyboardEvent<HTMLInputElement>,
  ) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        filteredProducts.length > 0 ? (prev + 1) % filteredProducts.length : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setHighlightedIdx((prev) =>
        filteredProducts.length > 0
          ? (prev - 1 + filteredProducts.length) % filteredProducts.length
          : 0,
      );
    } else if (e.key === "Escape") {
      if (searchQuery.trim() !== "") {
        e.preventDefault();
        e.stopPropagation();
        setSearchQuery("");
        setRemoteSearchState(null);
        setHighlightedIdx(0);
      }
    } else if (e.key === "Enter") {
      e.preventDefault();
      const rawQ = searchQuery.trim();
      const q = rawQ.toLowerCase();
      if (!q) return;

      // Exact barcode or SKU instant add from loaded cache
      let exact: PosProductOption | undefined;
      for (const p of productsById.values()) {
        if (
          (p.barcode && p.barcode.toLowerCase() === q) ||
          p.sku.toLowerCase() === q
        ) {
          exact = p;
          break;
        }
      }
      if (exact) {
        addProductToCart(exact);
        setSearchQuery("");
        setRemoteSearchState(null);
        setHighlightedIdx(0);
        return;
      }

      const target = filteredProducts[highlightedIdx] ?? filteredProducts[0];
      if (target) {
        addProductToCart(target);
        setSearchQuery("");
        setRemoteSearchState(null);
        setHighlightedIdx(0);
        return;
      }

      // Immediate server lookup for fast barcode/SKU scan before 250ms debounce completes
      try {
        setSearchingQuery(rawQ);
        const res = await fetch(
          `/api/products/search?mode=pos&q=${encodeURIComponent(rawQ)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as { products?: PosProductOption[] };
        const found = data.products ?? [];
        mergeFetchedProducts(found);
        const pick =
          found.find(
            (p) =>
              (p.barcode && p.barcode.toLowerCase() === q) ||
              p.sku.toLowerCase() === q,
          ) ?? found[0];
        if (pick) {
          addProductToCart(pick);
          setSearchQuery("");
          setRemoteSearchState(null);
          setHighlightedIdx(0);
        }
      } finally {
        setSearchingQuery(null);
      }
    }
  };

  const handleCartUnitChange = (index: number, nextUnitId: string) => {
    setCart((prev) => {
      const target = prev[index];
      if (!target) return prev;
      const product = productsById.get(target.productId);
      const nextUnit = product?.units.find((u) => u.unitId === nextUnitId);

      const dupIdx = prev.findIndex(
        (l, idx) =>
          idx !== index &&
          l.productId === target.productId &&
          l.unitId === nextUnitId,
      );

      if (dupIdx >= 0) {
        const next = prev.filter((_, idx) => idx !== index);
        const adjusted = dupIdx > index ? dupIdx - 1 : dupIdx;
        const dup = next[adjusted]!;
        next[adjusted] = {
          ...dup,
          qty: add(safeDec(dup.qty), safeDec(target.qty)).toString(),
        };
        toast.info("একই প্রোডাক্ট ও ইউনিটের লাইন একত্র করা হয়েছে");
        return next;
      }

      const next = [...prev];
      next[index] = {
        ...target,
        unitId: nextUnitId,
        unitPrice: nextUnit?.computedSalePrice ?? target.unitPrice,
      };
      return next;
    });
  };

  const updateCartField = (
    index: number,
    field: "qty" | "unitPrice" | "discount",
    value: string,
  ) => {
    setCart((prev) => {
      const next = [...prev];
      next[index] = { ...next[index]!, [field]: value };
      return next;
    });
  };

  const removeCartLine = (index: number) => {
    setCart((prev) => prev.filter((_, idx) => idx !== index));
  };

  const addPaymentRow = () => {
    const usedIds = new Set(payments.map((p) => p.accountId));
    const nextAcc =
      accounts.find((a) => !usedIds.has(a.id)) ?? defaultCashAccount;
    if (!nextAcc) return;
    setPaidEdited(true);
    setCappedNote(null);
    setPayments((prev) => {
      const base = prev.map((row, i) =>
        !paidEdited && i === 0
          ? { ...row, amount: totalDec.gt(0) ? totalDec.toFixed(2) : "" }
          : row,
      );
      return [
        ...base,
        { key: nextRowKey("pay"), accountId: nextAcc.id, amount: "" },
      ];
    });
  };

  const updatePaymentRow = (
    index: number,
    field: "accountId" | "amount",
    value: string,
  ) => {
    if (field === "amount") {
      setPaidEdited(true);
      setCappedNote(null);
    }
    setPayments((prev) => {
      const next = prev.map((row, i) =>
        !paidEdited && field === "amount" && i === 0 && index !== 0
          ? { ...row, amount: totalDec.gt(0) ? totalDec.toFixed(2) : "" }
          : row,
      );
      next[index] = { ...next[index]!, [field]: value };
      return next;
    });
  };

  const removePaymentRow = (index: number) => {
    setPaidEdited(true);
    setCappedNote(null);
    if (payments.length <= 1) {
      updatePaymentRow(0, "amount", "");
      return;
    }
    setPayments((prev) => prev.filter((_, idx) => idx !== index));
  };

  const resetCartState = useCallback(() => {
    setCart([]);
    setInvoiceDiscount("");
    setNote("");
    setPaidEdited(false);
    setCappedNote(null);
    setCustomerId(walkInCustomer?.id ?? "");
    setPayments(
      defaultCashAccount
        ? [{ key: nextRowKey("pay"), accountId: defaultCashAccount.id, amount: "" }]
        : [],
    );
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    searchRef.current?.focus();
  }, [walkInCustomer, defaultCashAccount, nextRowKey]);

  // Totals (Decimal.js)
  const subtotalDec = useMemo(() => {
    return round2(
      cart.reduce((acc, l) => {
        const q = safeDec(l.qty);
        const p = safeDec(l.unitPrice);
        const d = safeDec(l.discount);
        if (q.lte(0) || p.lt(0)) return acc;
        const gross = round2(mul(q, p));
        const net = Decimal.max(0, round2(sub(gross, d)));
        return add(acc, net);
      }, new Decimal(0)),
    );
  }, [cart]);

  const invDiscountDec = round2(safeDec(invoiceDiscount));
  const totalDec = Decimal.max(0, round2(sub(subtotalDec, invDiscountDec)));
  const totalStr = totalDec.toFixed(2);

  // If grand total drops below a manually entered paid sum, cap payments at the new total
  const [prevTotalStr, setPrevTotalStr] = useState(totalStr);
  if (totalStr !== prevTotalStr) {
    const prevDec = round2(safeDec(prevTotalStr));
    setPrevTotalStr(totalStr);
    if (paidEdited && totalDec.lt(prevDec)) {
      const curSum = round2(
        payments.reduce((acc, p) => {
          const a = safeDec(p.amount);
          return a.gt(0) ? add(acc, a) : acc;
        }, new Decimal(0)),
      );
      if (curSum.gt(totalDec)) {
        setPayments((prev) => capPaymentRowsToTotal(prev, totalDec));
        setCappedNote(
          `মোট বিল কমে যাওয়ায় পরিশোধের পরিমাণ ${formatBDTBn(totalDec)}-এ সমন্বয় করা হয়েছে`,
        );
      }
    }
  }

  // Effective displayed payment rows: when auto-sync is active (!paidEdited),
  // row 0 always tracks the remaining bill (total - allocatedLater) automatically.
  const payableAtSaleDec = Decimal.max(0, round2(sub(totalDec, allocatedLaterDec)));
  const syncedAmt = payableAtSaleDec.gt(0) ? payableAtSaleDec.toFixed(2) : "";
  const effectivePayments = paidEdited
    ? payments
    : payments.map((row, idx) =>
        idx === 0 ? { ...row, amount: syncedAmt } : { ...row, amount: "" },
      );

  const tenderedDec = round2(
    effectivePayments.reduce((acc, p) => {
      const a = safeDec(p.amount);
      return a.gt(0) ? add(acc, a) : acc;
    }, new Decimal(0)),
  );

  const paidAtSaleDec = Decimal.min(payableAtSaleDec, tenderedDec);
  const paidDec = round2(add(paidAtSaleDec, allocatedLaterDec));
  const dueDec = Decimal.max(0, round2(sub(totalDec, paidDec)));
  const changeDec = Decimal.max(0, round2(sub(tenderedDec, payableAtSaleDec)));
  const isBelowAllocatedLater =
    allocatedLaterDec.gt(0) && totalDec.lt(allocatedLaterDec);

  const selectedCustomer = customers.find((c) => c.id === customerId);
  const isWalkInDueBlocked = Boolean(selectedCustomer?.isWalkIn && dueDec.gt(0));

  const fillFullPayment = () => {
    if (!defaultCashAccount) return;
    setPaidEdited(false);
    setCappedNote(null);
    setPayments([
      {
        key: nextRowKey("pay"),
        accountId: payments[0]?.accountId || defaultCashAccount.id,
        amount: payableAtSaleDec.gt(0) ? payableAtSaleDec.toFixed(2) : "",
      },
    ]);
  };

  const handleCompleteSale = () => {
    if (isPending) return;
    if (cart.length === 0) {
      toast.error("কার্টে কমপক্ষে একটি প্রোডাক্ট যোগ করুন");
      return;
    }
    if (!customerId) {
      toast.error("কাস্টমার নির্বাচন করুন");
      return;
    }

    // Validate each line + cumulative stock per product
    const qtyBaseByProduct = new Map<string, Decimal>();

    for (const line of cart) {
      const product = productsById.get(line.productId);
      const unit = product?.units.find((u) => u.unitId === line.unitId);
      if (!product || !unit) {
        toast.error("কার্টে অবৈধ প্রোডাক্ট বা ইউনিট আছে");
        return;
      }

      let validQty: Decimal;
      try {
        validQty = validateQty(line.qty, unit);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : "পরিমাণ সঠিক নয়");
        return;
      }

      const priceDec = round2(safeDec(line.unitPrice));
      if (line.unitPrice.trim() === "" || priceDec.lt(0)) {
        toast.error(`"${product.nameBn || product.name}" এর সঠিক দর দিন`);
        return;
      }

      if (isCashier && unit.computedSalePrice) {
        const setPrice = round2(unit.computedSalePrice);
        if (priceDec.lt(setPrice)) {
          toast.error(
            `ক্যাশিয়ার নির্ধারিত মূল্যের (${formatBDT(setPrice)}) নিচে দাম কমাতে পারবেন না`,
          );
          return;
        }
      }

      const lineGross = round2(mul(validQty, priceDec));
      const lineDisc = round2(safeDec(line.discount));
      if (lineDisc.lt(0) || lineDisc.gt(lineGross)) {
        toast.error(`"${product.nameBn || product.name}" এর লাইন ছাড় সঠিক নয়`);
        return;
      }

      const qtyBase = toBase(validQty, unit.factor).toDecimalPlaces(3);
      const prevTotalBase = qtyBaseByProduct.get(product.id) ?? new Decimal(0);
      const nextTotalBase = add(prevTotalBase, qtyBase);
      qtyBaseByProduct.set(product.id, nextTotalBase);

      const effectiveAvailableStock = add(
        toDec(product.stockQty),
        oldQtyBaseByProduct.get(product.id) ?? 0,
      );
      if (!allowNegativeStock && nextTotalBase.gt(effectiveAvailableStock)) {
        toast.error(
          `"${product.nameBn || product.name}" এর পর্যাপ্ত স্টক নেই (মজুদ আছে: ${product.stockDisplay})`,
        );
        return;
      }
    }

    if (invDiscountDec.gt(subtotalDec)) {
      toast.error("মোট ছাড় সাবটোটালের চেয়ে বেশি হতে পারবে না");
      return;
    }

    if (isWalkInDueBlocked) {
      toast.error(
        "সাধারণ ক্রেতার (Walk-in) কাছে বাকি বিক্রি করা যাবে না। কাস্টমার নির্বাচন করুন।",
      );
      return;
    }

    if (isEditMode && editReason.trim().length < 2) {
      toast.error("সংশোধনের কারণ লিখুন");
      return;
    }

    if (isBelowAllocatedLater) {
      toast.error(
        `এই বিক্রয়ে ইতিমধ্যে ${formatBDTBn(allocatedLaterDec)} বাকি আদায় হয়েছে; নতুন বিল তার চেয়ে কম হতে পারবে না`,
      );
      return;
    }

    const activePayments = effectivePayments
      .filter((p) => safeDec(p.amount).gt(0))
      .map((p) => ({
        accountId: p.accountId,
        amount: p.amount.trim(),
      }));

    startTransition(async () => {
      const result = editSale
        ? await editPostedSaleAction({
            id: editSale.id,
            customerId,
            date: saleDateYmd || editSale.dateYmd,
            items: cart.map((l) => ({
              productId: l.productId,
              unitId: l.unitId,
              qty: l.qty.trim(),
              unitPrice: l.unitPrice.trim(),
              discount: l.discount.trim() || "0",
            })),
            discount: invoiceDiscount.trim() || "0",
            payments: activePayments,
            note,
            reason: editReason.trim(),
          })
        : await createSaleAction({
            customerId,
            items: cart.map((l) => ({
              productId: l.productId,
              unitId: l.unitId,
              qty: l.qty.trim(),
              unitPrice: l.unitPrice.trim(),
              discount: l.discount.trim() || "0",
            })),
            discount: invoiceDiscount.trim() || "0",
            payments: activePayments,
            note,
          });

      if (result.error || !result.sale) {
        toast.error(
          result.error ??
            (editSale ? "বিক্রয় সংশোধন করা যায়নি" : "বিক্রয় সম্পন্ন করা যায়নি"),
        );
        return;
      }

      toast.success(
        editSale
          ? `বিক্রয় ${result.sale.invoiceNo} সংশোধন করা হয়েছে`
          : `বিক্রয় ${result.sale.invoiceNo} সম্পন্ন হয়েছে`,
      );
      setCompletedSale(result.sale);
      if (!editSale) {
        resetCartState();
      }
      router.refresh();
    });
  };

  const completeSaleRef = useRef(handleCompleteSale);
  useEffect(() => {
    completeSaleRef.current = handleCompleteSale;
  });

  // Global keyboard shortcuts: F2 = search, F9 = save, Esc = clear cart
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F2") {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      } else if (e.key === "F9") {
        e.preventDefault();
        if (!completedSale) {
          completeSaleRef.current();
        }
      } else if (e.key === "Escape") {
        if (completedSale || customerOpen || cart.length === 0) return;
        const activeTag = document.activeElement?.tagName;
        if (activeTag === "INPUT" && searchQuery.trim() !== "") {
          setSearchQuery("");
          return;
        }
        e.preventDefault();
        if (window.confirm("কার্টের সব প্রোডাক্ট মুছে ফেলতে চান?")) {
          resetCartState();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [completedSale, customerOpen, cart.length, searchQuery, resetCartState]);

  const triggerPrint = (mode: MemoPrintMode) => {
    setPrintMode(mode);
    window.setTimeout(() => {
      window.print();
    }, 80);
  };

  return (
    <>
      <div className="grid gap-4 lg:grid-cols-12 print:hidden">
        {/* LEFT PANEL: Product Search + Top 12 Products Grid */}
        <div className="space-y-4 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-bold tracking-tight">
                  {editSale
                    ? `বিক্রয় সংশোধন — ${editSale.invoiceNo}`
                    : "বিক্রয় POS"}
                </h1>
                {editSale && (
                  <Badge variant="outline" className="text-xs">
                    সংশোধন মোড
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                শর্টকাট: <kbd className="rounded border px-1">F2</kbd> খুঁজুন •{" "}
                <kbd className="rounded border px-1">F9</kbd> সেভ •{" "}
                <kbd className="rounded border px-1">Esc</kbd> বন্ধ/খালি
              </p>
            </div>
            {editSale && (
              <LinkButton
                variant="outline"
                size="sm"
                href={`/sales/${editSale.id}`}
              >
                বিস্তারিত ফিরুন
              </LinkButton>
            )}
          </div>

          {/* Search box */}
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={searchRef}
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setHighlightedIdx(0);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder="পণ্য খুঁজুন বা বারকোড স্ক্যান করে Enter চাপুন (F2)..."
              className="h-11 pl-9 text-base"
              autoFocus
            />

            {searchQuery.trim() !== "" && (
              <div className="absolute z-30 mt-1 max-h-80 w-full overflow-y-auto rounded-lg border bg-popover p-1 shadow-lg">
                {filteredProducts.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">
                    {isSearching
                      ? "খোঁজা হচ্ছে..."
                      : "কোনো প্রোডাক্ট পাওয়া যায়নি"}
                  </p>
                ) : (
                  filteredProducts.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        addProductToCart(p);
                        setSearchQuery("");
                        setHighlightedIdx(0);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm ${
                        idx === highlightedIdx
                          ? "bg-accent text-accent-foreground"
                          : "hover:bg-muted"
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">
                          <HighlightedText
                            text={p.nameBn || p.name}
                            query={searchQuery}
                          />
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          <HighlightedText text={p.sku} query={searchQuery} />
                          {p.nameBn && (
                            <>
                              {" • "}
                              <HighlightedText
                                text={p.name}
                                query={searchQuery}
                              />
                            </>
                          )}
                          {p.brandName && (
                            <>
                              {" • ব্র্যান্ড: "}
                              <HighlightedText
                                text={p.brandName}
                                query={searchQuery}
                              />
                            </>
                          )}
                          {" • স্টক: "}
                          {p.stockDisplay}
                        </p>
                      </div>
                      <span className="ml-2 shrink-0 font-semibold tabular-nums">
                        {p.defaultSalePrice
                          ? `${formatBDTBn(p.defaultSalePrice)}/${p.defaultSaleUnitNameBn}`
                          : "—"}
                      </span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          {/* 12 Most-Sold Products Grid */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-muted-foreground">
                জনপ্রিয় প্রোডাক্ট ({toBanglaDigits(String(topProducts.length))})
              </CardTitle>
            </CardHeader>
            <CardContent>
              {topProducts.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  কোনো সক্রিয় প্রোডাক্ট নেই
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {topProducts.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => addProductToCart(p)}
                      className="flex flex-col justify-between rounded-lg border bg-card p-3 text-left transition hover:border-primary hover:bg-accent/40 active:scale-[0.99]"
                    >
                      <div>
                        <p className="line-clamp-2 text-sm font-semibold leading-snug">
                          {p.nameBn || p.name}
                        </p>
                        {p.nameBn && (
                          <p className="truncate text-[11px] text-muted-foreground">
                            {p.name}
                          </p>
                        )}
                      </div>

                      <div className="mt-2 space-y-1">
                        <p className="text-sm font-bold text-primary">
                          {p.defaultSalePrice
                            ? `${formatBDTBn(p.defaultSalePrice)} / ${p.defaultSaleUnitNameBn}`
                            : "দর নির্ধারিত নয়"}
                        </p>
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[11px] text-muted-foreground">
                            স্টক: {p.stockDisplay}
                          </span>
                          {p.isLowStock && (
                            <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                              কম
                            </Badge>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        {/* RIGHT PANEL: Cart + Customer + Payments */}
        <div className="space-y-4 lg:col-span-5">
          {/* Customer Bar */}
          <Card>
            <CardContent className="pt-4 space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-xs text-muted-foreground">ক্রেতা</Label>
                <QuickCustomer
                  triggerLabel="নতুন কাস্টমার"
                  onCreated={(created) => {
                    const nextCustomer: PosCustomerOption = {
                      id: created.id,
                      name: created.name,
                      phone: created.phone,
                      isWalkIn: false,
                      balance: "0.00",
                    };
                    setCustomers((prev) => [...prev, nextCustomer]);
                    setCustomerId(created.id);
                  }}
                />
              </div>

              <Popover open={customerOpen} onOpenChange={setCustomerOpen}>
                <PopoverTrigger
                  render={
                    <Button
                      type="button"
                      variant="outline"
                      className="w-full justify-between font-normal"
                      disabled={isPending}
                    />
                  }
                >
                  <span className="truncate">
                    {selectedCustomer
                      ? `${selectedCustomer.name}${selectedCustomer.phone ? ` (${selectedCustomer.phone})` : ""}`
                      : "কাস্টমার নির্বাচন করুন"}
                  </span>
                  <ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
                </PopoverTrigger>
                <PopoverContent className="w-80 p-2" align="start">
                  <Input
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="কাস্টমারের নাম বা ফোন..."
                    className="mb-2 h-8"
                    autoFocus
                  />
                  <div className="max-h-56 overflow-y-auto space-y-0.5">
                    {filteredCustomers.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">
                        কোনো কাস্টমার পাওয়া যায়নি
                      </p>
                    ) : (
                      filteredCustomers.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setCustomerId(c.id);
                            setCustomerOpen(false);
                            setCustomerQuery("");
                          }}
                          className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {c.name}
                              {c.isWalkIn && (
                                <span className="ml-1.5 text-xs text-muted-foreground">
                                  (Walk-in)
                                </span>
                              )}
                            </p>
                            {c.phone && (
                              <p className="text-xs text-muted-foreground">
                                {c.phone}
                              </p>
                            )}
                          </div>
                          {c.id === customerId && (
                            <Check className="size-4 shrink-0 text-primary" />
                          )}
                        </button>
                      ))
                    )}
                  </div>
                </PopoverContent>
              </Popover>

              {selectedCustomer &&
                !selectedCustomer.isWalkIn &&
                toDec(selectedCustomer.balance).gt(0) && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs">
                    <span>
                      বর্তমান বাকি:{" "}
                      <strong className="tabular-nums text-destructive">
                        {formatBDT(selectedCustomer.balance)}
                      </strong>
                    </span>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setDuePaymentOpen(true)}
                      disabled={isPending}
                    >
                      <Banknote className="mr-1 size-3" />
                      বাকি আদায়
                    </Button>
                  </div>
                )}
            </CardContent>
          </Card>

          {/* Cart Items */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="flex items-center gap-2 text-base">
                <ShoppingCart className="size-4" />
                কার্ট ({toBanglaDigits(String(cart.length))})
              </CardTitle>
              {cart.length > 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    if (window.confirm("কার্টের সব প্রোডাক্ট মুছে ফেলতে চান?")) {
                      resetCartState();
                    }
                  }}
                  disabled={isPending}
                >
                  <RotateCcw className="mr-1 size-3.5" />
                  খালি করুন
                </Button>
              )}
            </CardHeader>

            <CardContent className="space-y-3">
              {cart.length === 0 ? (
                <div className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
                  বাম পাশ থেকে প্রোডাক্ট নির্বাচন করুন বা বারকোড স্ক্যান করুন
                </div>
              ) : (
                <div className="max-h-[380px] space-y-2.5 overflow-y-auto pr-1">
                  {cart.map((line, index) => {
                    const product = productsById.get(line.productId);
                    if (!product) return null;
                    const unit = product.units.find(
                      (u) => u.unitId === line.unitId,
                    );

                    let qtyError: string | null = null;
                    let baseConversion: string | null = null;
                    if (unit && line.qty.trim() !== "") {
                      try {
                        const vq = validateQty(line.qty, unit);
                        const baseQty = toBase(vq, unit.factor).toDecimalPlaces(
                          3,
                        );
                        baseConversion = `= ${toBanglaDigits(baseQty.toString())} ${product.baseUnitNameBn}`;
                      } catch (err) {
                        qtyError =
                          err instanceof Error ? err.message : "পরিমাণ ভুল";
                      }
                    }

                    const setPrice = unit?.computedSalePrice
                      ? round2(unit.computedSalePrice)
                      : null;
                    const priceBelowFloor = Boolean(
                      isCashier &&
                        setPrice !== null &&
                        line.unitPrice.trim() !== "" &&
                        round2(safeDec(line.unitPrice)).lt(setPrice),
                    );

                    const lineGross = round2(
                      mul(safeDec(line.qty), safeDec(line.unitPrice)),
                    );
                    const lineNet = Decimal.max(
                      0,
                      round2(sub(lineGross, safeDec(line.discount))),
                    );

                    return (
                      <div
                        key={line.key}
                        className="rounded-lg border bg-muted/20 p-2.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {product.nameBn || product.name}
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              স্টক: {product.stockDisplay}
                              {baseConversion && (
                                <span className="ml-2 font-medium text-primary">
                                  {baseConversion}
                                </span>
                              )}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="tabular-nums text-sm font-bold">
                              {formatBDTBn(lineNet)}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              onClick={() => removeCartLine(index)}
                              disabled={isPending}
                              aria-label="মুছুন"
                            >
                              <Trash2 className="size-3.5 text-destructive" />
                            </Button>
                          </div>
                        </div>

                        <div className="grid grid-cols-4 gap-1.5">
                          <div>
                            <Label className="text-[10px] text-muted-foreground">
                              ইউনিট
                            </Label>
                            <Select
                              value={line.unitId}
                              onValueChange={(val) => {
                                if (val) handleCartUnitChange(index, val);
                              }}
                              disabled={isPending}
                            >
                              <SelectTrigger className="h-7 w-full text-xs">
                                <span className="truncate">
                                  {unit?.nameBn ?? "ইউনিট"}
                                </span>
                              </SelectTrigger>
                              <SelectContent>
                                {product.units.map((u) => (
                                  <SelectItem key={u.unitId} value={u.unitId}>
                                    {u.nameBn}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>

                          <div>
                            <Label className="text-[10px] text-muted-foreground">
                              পরিমাণ
                            </Label>
                            <Input
                              inputMode="decimal"
                              value={line.qty}
                              onChange={(e) =>
                                updateCartField(index, "qty", e.target.value)
                              }
                              aria-invalid={Boolean(qtyError)}
                              className="h-7 text-xs"
                              disabled={isPending}
                            />
                          </div>

                          <div>
                            <Label className="text-[10px] text-muted-foreground">
                              দর (৳)
                            </Label>
                            <Input
                              inputMode="decimal"
                              value={line.unitPrice}
                              onChange={(e) =>
                                updateCartField(
                                  index,
                                  "unitPrice",
                                  e.target.value,
                                )
                              }
                              aria-invalid={priceBelowFloor}
                              className="h-7 text-xs"
                              disabled={isPending}
                            />
                          </div>

                          <div>
                            <Label className="text-[10px] text-muted-foreground">
                              ছাড় (৳)
                            </Label>
                            <Input
                              inputMode="decimal"
                              value={line.discount}
                              onChange={(e) =>
                                updateCartField(
                                  index,
                                  "discount",
                                  e.target.value,
                                )
                              }
                              placeholder="0"
                              className="h-7 text-xs"
                              disabled={isPending}
                            />
                          </div>
                        </div>

                        {qtyError && (
                          <p className="text-[11px] text-destructive">
                            {qtyError}
                          </p>
                        )}
                        {priceBelowFloor && setPrice && (
                          <p className="text-[11px] text-destructive">
                            নির্ধারিত দর {formatBDTBn(setPrice)} এর নিচে দেওয়া যাবে না
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Totals + Payments */}
              <div className="space-y-2.5 border-t pt-3 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">সাবটোটাল</span>
                  <span className="tabular-nums font-medium">
                    {formatBDTBn(subtotalDec)}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <Label
                    htmlFor="pos-inv-discount"
                    className="font-normal text-muted-foreground"
                  >
                    ইনভয়েস ছাড় (৳)
                    {isCashier && (
                      <span className="ml-1 text-[11px] text-amber-600 dark:text-amber-400">
                        (সর্বোচ্চ {toBanglaDigits(cashierMaxDiscountPct)}%)
                      </span>
                    )}
                  </Label>
                  <Input
                    id="pos-inv-discount"
                    inputMode="decimal"
                    value={invoiceDiscount}
                    onChange={(e) => setInvoiceDiscount(e.target.value)}
                    placeholder="0"
                    className="h-8 w-32 text-right tabular-nums"
                    disabled={isPending}
                  />
                </div>

                <div className="flex items-center justify-between border-t pt-2 text-lg font-bold">
                  <span>সর্বমোট</span>
                  <span className="tabular-nums text-primary">
                    {formatBDTBn(totalDec)}
                  </span>
                </div>

                {/* Payment rows */}
                <div className="space-y-2 border-t pt-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">
                      পরিশোধের পরিমাণ
                    </span>
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={fillFullPayment}
                        disabled={isPending || totalDec.isZero()}
                      >
                        পুরো বিল
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={addPaymentRow}
                        disabled={isPending}
                      >
                        <Plus className="mr-1 size-3" />
                        পেমেন্ট যোগ
                      </Button>
                    </div>
                  </div>

                  {effectivePayments.map((row, idx) => {
                    const acc = accountsById.get(row.accountId);
                    return (
                      <div key={row.key} className="flex items-center gap-1.5">
                        <Select
                          value={row.accountId}
                          onValueChange={(val) => {
                            if (val) updatePaymentRow(idx, "accountId", val);
                          }}
                          disabled={isPending}
                        >
                          <SelectTrigger className="h-8 w-36 text-xs">
                            <span className="truncate">
                              {acc?.name ?? "অ্যাকাউন্ট"}
                            </span>
                          </SelectTrigger>
                          <SelectContent>
                            {accounts.map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Input
                          inputMode="decimal"
                          value={row.amount}
                          onChange={(e) =>
                            updatePaymentRow(idx, "amount", e.target.value)
                          }
                          placeholder="0.00"
                          className="h-8 flex-1 text-right tabular-nums"
                          disabled={isPending}
                        />

                        {effectivePayments.length > 1 && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            onClick={() => removePaymentRow(idx)}
                            disabled={isPending}
                          >
                            <Trash2 className="size-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    );
                  })}

                  {totalDec.gt(0) && dueDec.gt(0) ? (
                    <p className="text-xs font-medium text-destructive tabular-nums">
                      বাকি থাকবে {formatBDTBn(dueDec)}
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

                {/* Paid / Change / Due */}
                <div className="space-y-1 rounded-lg bg-muted/50 p-2.5 text-sm">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">গৃহীত</span>
                    <span className="tabular-nums font-medium">
                      {formatBDTBn(paidDec)}
                    </span>
                  </div>
                  {changeDec.gt(0) && (
                    <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                      <span>ফেরত দিতে হবে (Change)</span>
                      <span className="tabular-nums">
                        {formatBDTBn(changeDec)}
                      </span>
                    </div>
                  )}
                  {dueDec.gt(0) && (
                    <div className="flex justify-between font-semibold text-destructive">
                      <span>বাকি (Due)</span>
                      <span className="tabular-nums">{formatBDTBn(dueDec)}</span>
                    </div>
                  )}
                </div>

                {isWalkInDueBlocked && (
                  <div
                    role="alert"
                    className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                  >
                    <AlertCircle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      সাধারণ ক্রেতার কাছে বাকি বিক্রি করা যাবে না। পূর্ণ টাকা গ্রহণ করুন অথবা নির্দিষ্ট কাস্টমার নির্বাচন করুন।
                    </span>
                  </div>
                )}

                {editSale && (
                  <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/70 p-2.5 dark:border-amber-800 dark:bg-amber-950/30">
                    {allocatedLaterDec.gt(0) && (
                      <p className="text-xs font-medium text-amber-800 dark:text-amber-300">
                        এই বিক্রয়ে ইতিমধ্যে বাকি আদায় হয়েছে:{" "}
                        <span className="tabular-nums">
                          {formatBDTBn(allocatedLaterDec)}
                        </span>
                      </p>
                    )}
                    <div className="space-y-1">
                      <Label htmlFor="pos-edit-date" className="text-xs">
                        তারিখ
                      </Label>
                      <Input
                        id="pos-edit-date"
                        type="date"
                        value={saleDateYmd}
                        onChange={(e) => setSaleDateYmd(e.target.value)}
                        className="h-8 text-xs"
                        disabled={isPending}
                      />
                    </div>
                    <div className="space-y-1">
                      <Label htmlFor="pos-edit-reason" className="text-xs">
                        সংশোধনের কারণ *
                      </Label>
                      <Input
                        id="pos-edit-reason"
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        placeholder="যেমন: ভুল পণ্য পরিবর্তন বা পরিমাণ ঠিক করা"
                        className="h-8 text-xs"
                        disabled={isPending}
                      />
                    </div>
                  </div>
                )}

                <Button
                  type="button"
                  size="lg"
                  className="w-full text-base font-semibold"
                  disabled={
                    isPending ||
                    cart.length === 0 ||
                    isWalkInDueBlocked ||
                    isBelowAllocatedLater
                  }
                  onClick={handleCompleteSale}
                >
                  {isPending ? (
                    <>
                      <Loader2 className="mr-2 size-4 animate-spin" />
                      সেভ হচ্ছে...
                    </>
                  ) : editSale ? (
                    "সংশোধন সেভ করুন (F9)"
                  ) : (
                    "বিক্রয় সম্পন্ন করুন (F9)"
                  )}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Post-Sale Success & Print Dialog */}
      <Dialog
        open={Boolean(completedSale)}
        onOpenChange={(open) => {
          if (!open) {
            setCompletedSale(null);
            searchRef.current?.focus();
          }
        }}
      >
        <DialogContent className="sm:max-w-md print:hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
              {editSale ? "বিক্রয় সংশোধন সম্পন্ন হয়েছে!" : "বিক্রয় সম্পন্ন হয়েছে!"}
            </DialogTitle>
            <DialogDescription>
              মেমো নং:{" "}
              <span className="tabular-nums font-semibold text-foreground">
                {completedSale?.invoiceNo}
              </span>
            </DialogDescription>
          </DialogHeader>

          {completedSale && (
            <div className="space-y-1.5 rounded-lg bg-muted/50 p-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">ক্রেতা</span>
                <span className="font-medium">
                  {completedSale.customerName}
                </span>
              </div>
              <div className="flex justify-between font-semibold">
                <span>সর্বমোট</span>
                <span>{formatBDTBn(completedSale.total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">পরিশোধ</span>
                <span>{formatBDTBn(completedSale.paid)}</span>
              </div>
              {toDec(completedSale.due).gt(0) && (
                <div className="flex justify-between font-semibold text-destructive">
                  <span>বাকি</span>
                  <span>{formatBDTBn(completedSale.due)}</span>
                </div>
              )}
              {toDec(completedSale.change).gt(0) && (
                <div className="flex justify-between font-semibold text-emerald-700 dark:text-emerald-400">
                  <span>ফেরত (Change)</span>
                  <span>{formatBDTBn(completedSale.change)}</span>
                </div>
              )}
            </div>
          )}

          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <div className="grid w-full grid-cols-2 gap-2">
              <Button
                type="button"
                variant={shop.defaultPrintSize === "80mm" ? "default" : "outline"}
                onClick={() => triggerPrint("thermal")}
              >
                <Printer className="mr-1.5 size-4" />
                মেমো প্রিন্ট (৮০মিমি)
              </Button>
              <Button
                type="button"
                variant={shop.defaultPrintSize === "a4" ? "default" : "outline"}
                onClick={() => triggerPrint("a4")}
              >
                <Printer className="mr-1.5 size-4" />
                A4 প্রিন্ট
              </Button>
            </div>
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              onClick={() => {
                if (editSale) {
                  router.push(`/sales/${editSale.id}`);
                  return;
                }
                setCompletedSale(null);
                searchRef.current?.focus();
              }}
            >
              {editSale ? "মেমো বিস্তারিত দেখুন" : "নতুন বিক্রয়"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Customer Due Payment Dialog */}
      <PartyPaymentDialog
        open={duePaymentOpen}
        onOpenChange={setDuePaymentOpen}
        partyType="CUSTOMER"
        partyId={selectedCustomer && !selectedCustomer.isWalkIn ? selectedCustomer.id : null}
        onSuccess={(receipt) => {
          setCustomers((prev) =>
            prev.map((c) =>
              c.id === receipt.partyId
                ? { ...c, balance: receipt.remainingDue }
                : c,
            ),
          );
        }}
      />

      {/* Printable Memo Container */}
      {completedSale && !duePaymentOpen && (
        <SaleMemo
          sale={completedSale}
          shop={shop}
          mode={printMode}
          printOnly
        />
      )}
    </>
  );
}
