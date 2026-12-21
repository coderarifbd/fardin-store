import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

interface MobileSetupState {
  ownerId: string;
  cashierId: string;
  productId: string;
  productSku: string;
  productNameBn: string;
  createdCategoryId: string | null;
  createdBrandId: string | null;
  baselineAccounts: Record<string, string>;
}

const RUN_TAG = String(Date.now()).slice(-6);
const OWNER_PHONE = "01999977701";
const OWNER_PASS = "MobOwner#2026";
const CASHIER_PHONE = "01999977702";
const CASHIER_PASS = "MobCashier#2026";

const HELPER_PATH = path.resolve(process.cwd(), "tests/e2e/db-helper.ts");

function runDbHelper<T>(cmd: string, payload: Record<string, unknown>): T {
  const tsxCli = path.resolve(
    process.cwd(),
    "node_modules/tsx/dist/cli.mjs",
  );
  const out = execFileSync(process.execPath, [tsxCli, HELPER_PATH, cmd], {
    cwd: process.cwd(),
    encoding: "utf8",
    env: {
      ...process.env,
      E2E_PAYLOAD: JSON.stringify(payload),
    },
    timeout: 60_000,
  }).trim();

  const lastLine = out.split(/\r?\n/).filter(Boolean).pop() ?? "{}";
  return JSON.parse(lastLine) as T;
}

async function loginAs(page: Page, phone: string, password: string) {
  await page.goto("/login");
  await page.locator("#phone").fill(phone);
  await page.locator("#password").fill(password);
  await page.getByRole("button", { name: "লগইন করুন" }).click();
  await page.waitForURL((url) => url.pathname === "/", { timeout: 25_000 });
}

let state: MobileSetupState;

test.describe.serial("Mobile overhaul, smart search & POS cost security", () => {
  test.beforeAll(() => {
    state = runDbHelper<MobileSetupState>("setup-mobile", {
      ownerPhone: OWNER_PHONE,
      ownerPass: OWNER_PASS,
      cashierPhone: CASHIER_PHONE,
      cashierPass: CASHIER_PASS,
      runTag: RUN_TAG,
    });
  });

  test.afterAll(() => {
    if (!state) return;
    runDbHelper("cleanup-mobile", {
      ownerId: state.ownerId,
      cashierId: state.cashierId,
      ownerPhone: OWNER_PHONE,
      cashierPhone: CASHIER_PHONE,
      productId: state.productId,
      createdCategoryId: state.createdCategoryId,
      createdBrandId: state.createdBrandId,
      baselineAccounts: state.baselineAccounts,
    });
  });

  test("Mobile (360x780): POS search -> add -> unit change -> qty + -> pay -> success; cards on /products; no horizontal overflow", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await loginAs(page, OWNER_PHONE, OWNER_PASS);

    // 1) POS mobile flow
    await page.goto("/pos");
    await expect(page.getByText("জনপ্রিয় প্রোডাক্ট")).toBeHidden();

    const searchBox = page.getByPlaceholder("পণ্য খুঁজুন…");
    await expect(searchBox).toBeVisible();

    // Check all 4 smart queries return the AC-DC light first on POS
    for (const q of ["ac dc", "dc ac", "এসি ডিসি", "ericson 12"]) {
      await searchBox.fill(q);
      const firstResult = page.getByTestId("pos-search-result").first();
      await expect(firstResult).toBeVisible({ timeout: 10_000 });
      await expect(firstResult).toContainText(state.productNameBn);
      // OWNER sees purchase cost line in POS search
      await expect(firstResult).toContainText("ক্রয়:");
    }

    // Add via "ac dc"
    await searchBox.fill("ac dc");
    const hit = page.getByTestId("pos-search-result").first();
    await expect(hit).toContainText(state.productNameBn);
    await hit.click();

    const cartCard = page.getByTestId("pos-cart-item").first();
    await expect(cartCard).toBeVisible();
    await expect(cartCard).toContainText(state.productNameBn);

    // Change unit from পিস -> বক্স
    await cartCard.getByRole("combobox", { name: "ইউনিট" }).click();
    await page.getByRole("option", { name: "বক্স" }).click();

    // Qty + stepper
    await cartCard.getByRole("button", { name: "পরিমাণ বাড়ান" }).click();
    await expect(cartCard.getByLabel("পরিমাণ")).toHaveValue("2");

    // Sticky bottom bar -> "পেমেন্ট" -> Sheet -> "সেভ করুন"
    await page.getByRole("button", { name: "পেমেন্ট" }).click();
    const saveBtn = page.getByRole("button", { name: "সেভ করুন" });
    await expect(saveBtn).toBeVisible();
    await saveBtn.click();

    // Success sheet
    await expect(page.getByText("বিক্রয় সম্পন্ন হয়েছে!")).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "নতুন বিক্রয়" }).click();

    // 2) /products shows mobile cards & smart search finds AC-DC light first
    await page.goto("/products");
    await expect(page.getByTestId("product-mobile-card").first()).toBeVisible();
    await expect(page.locator("table")).toBeHidden();

    const prodSearch = page.getByPlaceholder("নাম, ব্র্যান্ড বা SKU…");
    for (const q of ["ac dc", "dc ac", "এসি ডিসি", "ericson 12"]) {
      await prodSearch.fill(q);
      await expect(
        page.getByTestId("product-mobile-card").first(),
      ).toContainText(state.productNameBn, { timeout: 10_000 });
    }

    // 3) Verify zero horizontal overflow across main pages at 360px
    const mainRoutes = [
      "/",
      "/pos",
      "/products",
      "/products/new",
      "/stock",
      "/sales",
      "/purchases",
      "/purchases/new",
      "/customers",
      "/suppliers",
      "/expenses",
      "/accounts",
      "/dues",
      "/employees",
      "/reports",
      "/settings",
      "/users",
    ];

    for (const route of mainRoutes) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Horizontal overflow on ${route} at 360px (scrollWidth=${overflow.scrollWidth}, clientWidth=${overflow.clientWidth})`,
      ).toBeLessThanOrEqual(overflow.clientWidth + 1);
    }

    // Spot-check 390px, 768px, 1280px on key screens
    for (const vp of [
      { width: 390, height: 844 },
      { width: 768, height: 1024 },
      { width: 1280, height: 800 },
    ]) {
      await page.setViewportSize(vp);
      for (const route of ["/", "/pos", "/products", "/purchases/new"]) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
        }));
        expect(
          overflow.scrollWidth,
          `Overflow on ${route} at ${vp.width}px`,
        ).toBeLessThanOrEqual(overflow.clientWidth + 1);
      }
    }
  });

  test("CASHIER POS search API JSON contains ZERO cost/avgCost/margin/purchasePrice fields", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 780 });
    await loginAs(page, CASHIER_PHONE, CASHIER_PASS);

    const res = await page.request.get(
      `/api/products/search?mode=pos&q=${encodeURIComponent("ac dc")}`,
    );
    expect(res.status()).toBe(200);
    const bodyText = await res.text();
    const parsed = JSON.parse(bodyText) as {
      products: Array<Record<string, unknown>>;
    };

    expect(parsed.products.length).toBeGreaterThanOrEqual(1);
    expect(bodyText).not.toContain("avgCost");
    expect(bodyText).not.toContain("defaultUnitCost");
    expect(bodyText).not.toContain("defaultUnitMarginPct");
    expect(bodyText).not.toContain("purchasePrice");
    expect(bodyText.toLowerCase()).not.toContain("margin");

    // Also verify CASHIER cannot see "ক্রয়:" on POS UI search results
    await page.goto("/pos");
    const searchBox = page.getByPlaceholder("পণ্য খুঁজুন…");
    await searchBox.fill("ac dc");
    const firstResult = page.getByTestId("pos-search-result").first();
    await expect(firstResult).toBeVisible({ timeout: 10_000 });
    await expect(firstResult).not.toContainText("ক্রয়:");
  });
});
