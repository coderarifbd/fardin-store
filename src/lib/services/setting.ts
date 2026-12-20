import { cache } from "react";
import Decimal from "decimal.js";
import { db } from "@/lib/db";
import { round2, toDec } from "@/lib/money";
import { writeAuditLog } from "@/lib/services/audit";
import type { UpdateSettingsInput } from "@/lib/validations/setting";

const DEFAULT_SHOP_NAME = "ফারদিন স্টোর";

export interface ShopInfo {
  shopName: string;
  address: string;
  phone: string;
  logoUrl: string | null;
  memoFooter: string | null;
  showBanglaDigitsOnMemo: boolean;
  defaultPrintSize: "80mm" | "a4";
}

export interface FullSettingData {
  id: string;
  shopName: string;
  address: string;
  phone: string;
  logoUrl: string | null;
  memoFooter: string | null;
  invoicePrefix: string;
  purchasePrefix: string;
  currency: string;
  showBanglaDigitsOnMemo: boolean;
  defaultPrintSize: "80mm" | "a4";
  allowNegativeStock: boolean;
  cashierMaxDiscountPct: string;
  cashierExpenseLimit: string;
  defaultSaleUnitMode: "PRODUCT_DEFAULT" | "BASE_UNIT";
  fiscalYearStartMonth: number;
  defaultLowStock: string;
}

const DEFAULT_FULL_SETTING: FullSettingData = {
  id: "",
  shopName: DEFAULT_SHOP_NAME,
  address: "",
  phone: "",
  logoUrl: null,
  memoFooter: null,
  invoicePrefix: "INV",
  purchasePrefix: "PUR",
  currency: "BDT",
  showBanglaDigitsOnMemo: true,
  defaultPrintSize: "80mm",
  allowNegativeStock: false,
  cashierMaxDiscountPct: "5.00",
  cashierExpenseLimit: "500.00",
  defaultSaleUnitMode: "PRODUCT_DEFAULT",
  fiscalYearStartMonth: 1,
  defaultLowStock: "5",
};

function mapPrintSize(val: string | null | undefined): "80mm" | "a4" {
  return val === "a4" ? "a4" : "80mm";
}

function mapSaleUnitMode(
  val: string | null | undefined,
): "PRODUCT_DEFAULT" | "BASE_UNIT" {
  return val === "BASE_UNIT" ? "BASE_UNIT" : "PRODUCT_DEFAULT";
}

export const getShopName = cache(async (): Promise<string> => {
  try {
    const setting = await db.setting.findFirst({
      select: { shopName: true },
    });
    return setting?.shopName || DEFAULT_SHOP_NAME;
  } catch {
    return DEFAULT_SHOP_NAME;
  }
});

export const getShopInfo = cache(async (): Promise<ShopInfo> => {
  try {
    const setting = await db.setting.findFirst({
      select: {
        shopName: true,
        address: true,
        phone: true,
        logoUrl: true,
        memoFooter: true,
        showBanglaDigitsOnMemo: true,
        defaultPrintSize: true,
      },
    });
    return {
      shopName: setting?.shopName || DEFAULT_SHOP_NAME,
      address: setting?.address || "",
      phone: setting?.phone || "",
      logoUrl: setting?.logoUrl ?? null,
      memoFooter: setting?.memoFooter ?? null,
      showBanglaDigitsOnMemo: setting?.showBanglaDigitsOnMemo ?? true,
      defaultPrintSize: mapPrintSize(setting?.defaultPrintSize),
    };
  } catch {
    return {
      shopName: DEFAULT_SHOP_NAME,
      address: "",
      phone: "",
      logoUrl: null,
      memoFooter: null,
      showBanglaDigitsOnMemo: true,
      defaultPrintSize: "80mm",
    };
  }
});

const getCachedFullSettings = cache(async (): Promise<FullSettingData> => {
  const setting = await db.setting.findFirst();
  if (!setting) {
    return { ...DEFAULT_FULL_SETTING };
  }

  return {
    id: setting.id,
    shopName: setting.shopName,
    address: setting.address,
    phone: setting.phone,
    logoUrl: setting.logoUrl ?? null,
    memoFooter: setting.memoFooter ?? null,
    invoicePrefix: setting.invoicePrefix,
    purchasePrefix: setting.purchasePrefix,
    currency: setting.currency,
    showBanglaDigitsOnMemo: setting.showBanglaDigitsOnMemo,
    defaultPrintSize: mapPrintSize(setting.defaultPrintSize),
    allowNegativeStock: setting.allowNegativeStock,
    cashierMaxDiscountPct: round2(setting.cashierMaxDiscountPct).toFixed(2),
    cashierExpenseLimit: round2(setting.cashierExpenseLimit).toFixed(2),
    defaultSaleUnitMode: mapSaleUnitMode(setting.defaultSaleUnitMode),
    fiscalYearStartMonth: setting.fiscalYearStartMonth,
    defaultLowStock: toDec(setting.defaultLowStock).toString(),
  };
});

export async function getFullSettings(
  prismaClient: typeof db = db,
): Promise<FullSettingData> {
  if (prismaClient === db) {
    return getCachedFullSettings();
  }
  const setting = await prismaClient.setting.findFirst();
  if (!setting) {
    return { ...DEFAULT_FULL_SETTING };
  }

  return {
    id: setting.id,
    shopName: setting.shopName,
    address: setting.address,
    phone: setting.phone,
    logoUrl: setting.logoUrl ?? null,
    memoFooter: setting.memoFooter ?? null,
    invoicePrefix: setting.invoicePrefix,
    purchasePrefix: setting.purchasePrefix,
    currency: setting.currency,
    showBanglaDigitsOnMemo: setting.showBanglaDigitsOnMemo,
    defaultPrintSize: mapPrintSize(setting.defaultPrintSize),
    allowNegativeStock: setting.allowNegativeStock,
    cashierMaxDiscountPct: round2(setting.cashierMaxDiscountPct).toFixed(2),
    cashierExpenseLimit: round2(setting.cashierExpenseLimit).toFixed(2),
    defaultSaleUnitMode: mapSaleUnitMode(setting.defaultSaleUnitMode),
    fiscalYearStartMonth: setting.fiscalYearStartMonth,
    defaultLowStock: toDec(setting.defaultLowStock).toString(),
  };
}

function summarizeForAudit(s: FullSettingData) {
  return {
    shopName: s.shopName,
    address: s.address,
    phone: s.phone,
    logoUrl: s.logoUrl ? `[logo:${s.logoUrl.length} chars]` : null,
    memoFooter: s.memoFooter,
    invoicePrefix: s.invoicePrefix,
    purchasePrefix: s.purchasePrefix,
    showBanglaDigitsOnMemo: s.showBanglaDigitsOnMemo,
    defaultPrintSize: s.defaultPrintSize,
    allowNegativeStock: s.allowNegativeStock,
    cashierMaxDiscountPct: s.cashierMaxDiscountPct,
    cashierExpenseLimit: s.cashierExpenseLimit,
    defaultSaleUnitMode: s.defaultSaleUnitMode,
    fiscalYearStartMonth: s.fiscalYearStartMonth,
    defaultLowStock: s.defaultLowStock,
  };
}

export async function updateSettings(
  input: UpdateSettingsInput,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<FullSettingData> {
  const maxDisc = round2(input.cashierMaxDiscountPct);
  const expLimit = round2(input.cashierExpenseLimit);
  const lowStock = toDec(input.defaultLowStock).toDecimalPlaces(
    3,
    Decimal.ROUND_HALF_UP,
  );
  const logoUrl = input.logoUrl?.trim() ? input.logoUrl.trim() : null;
  const memoFooter = input.memoFooter?.trim() ? input.memoFooter.trim() : null;

  return prismaClient.$transaction(async (tx) => {
    const existing = await tx.setting.findFirst();

    const data = {
      shopName: input.shopName.trim(),
      address: input.address.trim(),
      phone: input.phone.trim(),
      logoUrl,
      memoFooter,
      invoicePrefix: input.invoicePrefix,
      purchasePrefix: input.purchasePrefix,
      showBanglaDigitsOnMemo: input.showBanglaDigitsOnMemo,
      defaultPrintSize: input.defaultPrintSize,
      allowNegativeStock: input.allowNegativeStock,
      cashierMaxDiscountPct: maxDisc.toFixed(2),
      cashierExpenseLimit: expLimit.toFixed(2),
      defaultSaleUnitMode: input.defaultSaleUnitMode,
      fiscalYearStartMonth: input.fiscalYearStartMonth,
      defaultLowStock: lowStock.toFixed(3),
    };

    let saved;
    let beforeSnapshot: FullSettingData | null = null;

    if (existing) {
      beforeSnapshot = {
        id: existing.id,
        shopName: existing.shopName,
        address: existing.address,
        phone: existing.phone,
        logoUrl: existing.logoUrl ?? null,
        memoFooter: existing.memoFooter ?? null,
        invoicePrefix: existing.invoicePrefix,
        purchasePrefix: existing.purchasePrefix,
        currency: existing.currency,
        showBanglaDigitsOnMemo: existing.showBanglaDigitsOnMemo,
        defaultPrintSize: mapPrintSize(existing.defaultPrintSize),
        allowNegativeStock: existing.allowNegativeStock,
        cashierMaxDiscountPct: round2(existing.cashierMaxDiscountPct).toFixed(2),
        cashierExpenseLimit: round2(existing.cashierExpenseLimit).toFixed(2),
        defaultSaleUnitMode: mapSaleUnitMode(existing.defaultSaleUnitMode),
        fiscalYearStartMonth: existing.fiscalYearStartMonth,
        defaultLowStock: toDec(existing.defaultLowStock).toString(),
      };
      saved = await tx.setting.update({
        where: { id: existing.id },
        data,
      });
    } else {
      saved = await tx.setting.create({ data });
    }

    const afterData: FullSettingData = {
      id: saved.id,
      shopName: saved.shopName,
      address: saved.address,
      phone: saved.phone,
      logoUrl: saved.logoUrl ?? null,
      memoFooter: saved.memoFooter ?? null,
      invoicePrefix: saved.invoicePrefix,
      purchasePrefix: saved.purchasePrefix,
      currency: saved.currency,
      showBanglaDigitsOnMemo: saved.showBanglaDigitsOnMemo,
      defaultPrintSize: mapPrintSize(saved.defaultPrintSize),
      allowNegativeStock: saved.allowNegativeStock,
      cashierMaxDiscountPct: round2(saved.cashierMaxDiscountPct).toFixed(2),
      cashierExpenseLimit: round2(saved.cashierExpenseLimit).toFixed(2),
      defaultSaleUnitMode: mapSaleUnitMode(saved.defaultSaleUnitMode),
      fiscalYearStartMonth: saved.fiscalYearStartMonth,
      defaultLowStock: toDec(saved.defaultLowStock).toString(),
    };

    await writeAuditLog(tx, {
      userId: actorId,
      action: "SETTING_UPDATE",
      entity: "Setting",
      entityId: saved.id,
      before: beforeSnapshot ? summarizeForAudit(beforeSnapshot) : undefined,
      after: summarizeForAudit(afterData),
    });

    return afterData;
  });
}
