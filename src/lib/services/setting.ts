import { db } from "@/lib/db";

const DEFAULT_SHOP_NAME = "ফারদিন স্টোর";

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
