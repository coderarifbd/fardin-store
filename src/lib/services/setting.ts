import { db } from "@/lib/db";

const DEFAULT_SHOP_NAME = "ফারদিন স্টোর";

export interface ShopInfo {
  shopName: string;
  address: string;
  phone: string;
  memoFooter: string | null;
}

export async function getShopName(): Promise<string> {
  try {
    const setting = await db.setting.findFirst({
      select: { shopName: true },
    });
    return setting?.shopName || DEFAULT_SHOP_NAME;
  } catch {
    return DEFAULT_SHOP_NAME;
  }
}

export async function getShopInfo(): Promise<ShopInfo> {
  try {
    const setting = await db.setting.findFirst({
      select: {
        shopName: true,
        address: true,
        phone: true,
        memoFooter: true,
      },
    });
    return {
      shopName: setting?.shopName || DEFAULT_SHOP_NAME,
      address: setting?.address || "",
      phone: setting?.phone || "",
      memoFooter: setting?.memoFooter ?? null,
    };
  } catch {
    return {
      shopName: DEFAULT_SHOP_NAME,
      address: "",
      phone: "",
      memoFooter: null,
    };
  }
}
