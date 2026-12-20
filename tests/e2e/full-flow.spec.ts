import { execFileSync } from "node:child_process";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import Decimal from "decimal.js";
import { formatBDTBn, sub } from "../../src/lib/money";

interface PnlSnapshot {
  grossSales: string;
  saleReturns: string;
  netSales: string;
  cogs: string;
  grossProfit: string;
  operatingExpenses: string;
  salaryExpense: string;
  stockLoss: string;
  netProfit: string;
}

interface SetupState {
  ownerId: string;
  cashierId: string;
  supplierId: string;
  customerId: string;
  createdCategoryId: string | null;
  baselineAccounts: Record<string, string>;
  baselineSkuCounter: number;
  baselinePnl: PnlSnapshot;
}

interface InspectState {
  product: { id: string; sku: string; stockQty: string; avgCost: string } | null;
  latestSale: { id: string; invoiceNo: string; total: string } | null;
  customerBalance: string | null;
  supplierBalance: string | null;
  pnl: PnlSnapshot;
}

const RUN_TAG = String(Date.now()).slice(-6);
const OWNER_PHONE = "01999988801";
const OWNER_PASS = "E2eOwner#2026";
const CASHIER_PHONE = "01999988802";
const CASHIER_PASS = "E2eCashier#2026";

const BARCODE = `E2E-BC-${RUN_TAG}`;
const PRODUCT_NAME_EN = `E2E Wire ${RUN_TAG}`;
const PRODUCT_NAME_BN = `ই২ই তার ${RUN_TAG}`;
const SUPPLIER_NAME = `ই২ই সাপ্লায়ার ${RUN_TAG}`;
const SUPPLIER_PHONE = `01777${RUN_TAG}`;
const CUSTOMER_NAME = `ই২ই কাস্টমার ${RUN_TAG}`;
const CUSTOMER_PHONE = `01888${RUN_TAG}`;
const EMPLOYEE_NAME = `ই২ই কর্মচারী ${RUN_TAG}`;
const EXPENSE_NOTE = `ই২ই নাস্তা ${RUN_TAG}`;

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

async function logout(page: Page) {
  await page.getByRole("button", { name: "লগআউট" }).click();
  await page.waitForURL((url) => url.pathname === "/login", { timeout: 25_000 });
}

let state: SetupState;

test.describe.serial("Fardin Store — Full E2E Flow", () => {
  test.beforeAll(() => {
    state = runDbHelper<SetupState>("setup", {
      ownerPhone: OWNER_PHONE,
      ownerPass: OWNER_PASS,
      cashierPhone: CASHIER_PHONE,
      cashierPass: CASHIER_PASS,
      supplierName: SUPPLIER_NAME,
      supplierPhone: SUPPLIER_PHONE,
      customerName: CUSTOMER_NAME,
      customerPhone: CUSTOMER_PHONE,
      runTag: RUN_TAG,
    });
  });

  test.afterAll(() => {
    if (!state) return;
    runDbHelper("cleanup", {
      barcode: BARCODE,
      ownerId: state.ownerId,
      cashierId: state.cashierId,
      ownerPhone: OWNER_PHONE,
      cashierPhone: CASHIER_PHONE,
      supplierId: state.supplierId,
      customerId: state.customerId,
      createdCategoryId: state.createdCategoryId,
      employeeName: EMPLOYEE_NAME,
      expenseNote: EXPENSE_NOTE,
      baselineAccounts: state.baselineAccounts,
      baselineSkuCounter: state.baselineSkuCounter,
    });
  });

  test("1. CASHIER login/logout, role blocking (/settings, /reports, /purchases), and zero cost/profit leakage", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    await loginAs(page, CASHIER_PHONE, CASHIER_PASS);

    // Cashier dashboard shows today's sales summary & POS link, never cost/profit
    await expect(page.getByText("আজকের বিক্রয়")).toBeVisible();
    await expect(page.getByText("এই মাসের নিট লাভ")).toHaveCount(0);

    // Restricted routes must redirect to /forbidden
    for (const blockedPath of ["/settings", "/reports", "/purchases"]) {
      await page.goto(blockedPath);
      await expect(page).toHaveURL(/\/forbidden/);
      await expect(page.getByText("অনুমতি নেই")).toBeVisible();
    }

    // Products & Sales pages must not leak cost/profit to CASHIER
    await page.goto("/products");
    await expect(page.getByRole("heading", { name: "প্রোডাক্ট" })).toBeVisible();
    await expect(page.getByText("গড় ক্রয়মূল্য")).toHaveCount(0);

    await page.goto("/sales");
    await expect(page.getByRole("heading", { name: "বিক্রয় তালিকা" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "লাভ" })).toHaveCount(0);

    // CASHIER cannot export anything (must get 403)
    const cashierExportRes = await page.request.get("/api/export/products?scope=all");
    expect(cashierExportRes.status()).toBe(403);

    await logout(page);
    await expect(page.getByRole("button", { name: "লগইন করুন" })).toBeVisible();

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual([]);
  });

  test("2. OWNER full workflow: product -> purchase -> POS -> return -> due/payment -> expense -> salary -> daily report & memo print", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") errors.push(`console.error: ${msg.text()}`);
    });

    await loginAs(page, OWNER_PHONE, OWNER_PASS);

    // -----------------------------------------------------------------------
    // A. Create product: SKU is read-only & auto-generated on save; base গজ + কয়েল factor 100
    // -----------------------------------------------------------------------
    await page.goto("/products/new");
    await expect(page.locator("#p-sku")).toBeDisabled();
    await expect(page.locator("#p-sku")).toHaveValue(
      "সেভ করার পর স্বয়ংক্রিয়ভাবে বসবে",
    );
    await page.locator("#p-nameBn").fill(PRODUCT_NAME_BN);
    await page.locator("#p-name").fill(PRODUCT_NAME_EN);
    await page.locator("#p-barcode").fill(BARCODE);

    // Base unit = গজ (yard)
    await page.locator("#p-baseUnit").click();
    await page.getByRole("option", { name: /গজ/ }).click();

    await page.locator('input[name="units.0.salePrice"]').fill("22");
    await page.locator('input[name="units.0.purchasePrice"]').fill("18");

    // Add extra unit: কয়েল factor 100
    await page.getByRole("button", { name: "ইউনিট যোগ করুন" }).click();
    const extraCard = page.locator("div.rounded-lg.border.bg-muted\\/20").nth(1);
    await extraCard.getByRole("combobox").click();
    await page.getByRole("option", { name: /কয়েল/ }).click();

    await page.locator('input[name="units.1.factor"]').fill("100");
    await page.locator('input[name="units.1.salePrice"]').fill("2050");
    await page.locator('input[name="units.1.purchasePrice"]').fill("1800");
    await extraCard.getByLabel("ডিফল্ট ক্রয় ইউনিট").check();

    await page.getByRole("button", { name: /সংরক্ষণ করুন/ }).click();
    await page.waitForURL(
      (url) =>
        url.pathname.startsWith("/products/") &&
        url.pathname !== "/products/new",
      { timeout: 25_000 },
    );

    const afterCreate = runDbHelper<InspectState>("inspect", {
      barcode: BARCODE,
    });
    expect(afterCreate.product).not.toBeNull();
    const autoSku = afterCreate.product!.sku;
    expect(autoSku).toMatch(/^P-\d{4,}$/);

    // Edit page must display the auto SKU as read-only
    await page.goto(`/products/${afterCreate.product!.id}/edit`);
    await expect(page.locator("#p-sku")).toBeDisabled();
    await expect(page.locator("#p-sku")).toHaveValue(autoSku);

    // -----------------------------------------------------------------------
    // B. Purchase 2 কয়েল @ 1800 + transport 200 (total 3800, paid 2000 Cash, due 1800) => +200 গজ, avgCost 19.00
    // -----------------------------------------------------------------------
    await page.goto("/purchases/new");

    await page.getByRole("button", { name: /সাপ্লায়ার নির্বাচন করুন/ }).click();
    await page.getByPlaceholder("সাপ্লায়ার খুঁজুন...").fill(SUPPLIER_NAME);
    await page.getByRole("button", { name: new RegExp(SUPPLIER_NAME) }).click();

    const purSearch = page.getByPlaceholder(/প্রোডাক্ট খুঁজুন/);
    await purSearch.fill(autoSku);
    await purSearch.press("Enter");

    const purRow = page.locator("tbody tr").first();
    await expect(purRow).toContainText(PRODUCT_NAME_BN);
    // Adding 1 coil @ 1800 must auto-fill paid = 1800.00 ("সম্পূর্ণ পরিশোধ")
    await expect(page.locator("#pur-paid")).toHaveValue("1800.00");
    await expect(page.getByText("সম্পূর্ণ পরিশোধ")).toBeVisible();

    // Typing 300 stops auto-sync, so changing qty to 2 keeps 300
    await page.locator("#pur-paid").fill("300");
    await expect(page.getByText(/বাকি থাকবে/)).toBeVisible();
    await purRow.locator('input:not([type="hidden"])').nth(0).fill("2");
    await expect(page.locator("#pur-paid")).toHaveValue("300");

    // Clicking "পুরো বিল" resets paid to 3600.00 and re-enables auto-sync
    await page.getByRole("button", { name: "পুরো বিল" }).click();
    await expect(page.locator("#pur-paid")).toHaveValue("3600.00");
    await expect(page.getByText("সম্পূর্ণ পরিশোধ")).toBeVisible();

    // Adding transport 200 auto-updates paid to 3800.00
    await page.locator("#pur-transport").fill("200");
    await expect(page.locator("#pur-paid")).toHaveValue("3800.00");

    // Now manually set paid = 2000 so supplier due = 1800 for subsequent supplier payment test
    await page.locator("#pur-paid").fill("2000");

    await page.getByRole("button", { name: "সেভ ও পোস্ট" }).click();
    await page.waitForURL(
      (url) =>
        url.pathname.startsWith("/purchases/") &&
        url.pathname !== "/purchases/new",
      { timeout: 25_000 },
    );

    const afterPurchase = runDbHelper<InspectState>("inspect", { sku: autoSku });
    expect(afterPurchase.product?.stockQty).toBe("200.000");
    expect(afterPurchase.product?.avgCost).toBe("19.00");

    // -----------------------------------------------------------------------
    // C. POS Sale #1 (Cash): 1 কয়েল @ 2050 + 15 গজ @ 22 = 2380
    // -----------------------------------------------------------------------
    await page.goto("/pos");
    await page.evaluate(() =>
      window.localStorage.removeItem("fardin-pos-cart-v1"),
    );
    await page.reload();

    const posSearch = page.getByPlaceholder(/প্রোডাক্ট খুঁজুন|বারকোড/);
    // Line 1: find by autoSku -> change unit to কয়েল -> qty 1
    await posSearch.fill(autoSku);
    await posSearch.press("Enter");

    const cartLines = page.locator("div.rounded-lg.border.bg-muted\\/20.p-2\\.5");
    await expect(cartLines).toHaveCount(1);
    await cartLines.nth(0).getByRole("combobox").click();
    await page.getByRole("option", { name: "কয়েল" }).click();
    await cartLines.nth(0).locator('input:not([type="hidden"])').nth(0).fill("1");

    // Line 2: find by manufacturer BARCODE -> defaults to গজ -> qty 15
    await posSearch.fill(BARCODE);
    await posSearch.press("Enter");
    await expect(cartLines).toHaveCount(2);
    await cartLines.nth(1).locator('input:not([type="hidden"])').nth(0).fill("15");

    // Payment must auto-fill to grand total 2380.00 with "সম্পূর্ণ পরিশোধ"
    const posPayInput = page.locator('input[placeholder="0.00"]').last();
    await expect(posPayInput).toHaveValue("2380.00");
    await expect(page.getByText("সম্পূর্ণ পরিশোধ")).toBeVisible();

    // Lowering payment for walk-in blocks sale & shows warning; "পুরো বিল" restores 2380.00
    await posPayInput.fill("1000");
    await expect(
      page.getByText(/সাধারণ ক্রেতার কাছে বাকি বিক্রি করা যাবে না/),
    ).toBeVisible();
    await page.getByRole("button", { name: "পুরো বিল" }).click();
    await expect(posPayInput).toHaveValue("2380.00");

    await page.getByRole("button", { name: /বিক্রয় সম্পন্ন করুন/ }).click();

    await expect(page.getByText("বিক্রয় সম্পন্ন হয়েছে!")).toBeVisible({
      timeout: 25_000,
    });

    const afterSale1 = runDbHelper<InspectState>("inspect", {
      ownerId: state.ownerId,
    });
    expect(afterSale1.latestSale).not.toBeNull();
    expect(afterSale1.latestSale!.total).toBe("2380.00");

    // Verify Memo Print view renders cleanly on /sales/[id]
    await page.goto(`/sales/${afterSale1.latestSale!.id}`);
    await expect(
      page.getByText(afterSale1.latestSale!.invoiceNo).first(),
    ).toBeVisible();
    await expect(page.locator(".print-document").first()).toBeAttached();
    await expect(page.locator(".print-document").first()).toContainText(
      afterSale1.latestSale!.invoiceNo,
    );

    // -----------------------------------------------------------------------
    // D. Sale Return: return 5 গজ (cash refund ৳110)
    // -----------------------------------------------------------------------
    await page.goto(`/sales/${afterSale1.latestSale!.id}/return`);
    const ydRow = page.locator("tbody tr", { hasText: "গজ" }).first();
    await ydRow.locator('input:not([type="hidden"])').nth(0).fill("5");

    await page.getByRole("button", { name: "ফেরত নিশ্চিত করুন" }).click();
    await expect(
      page.getByText("বিক্রয় ফেরত সফলভাবে সংরক্ষিত হয়েছে"),
    ).toBeVisible({
      timeout: 25_000,
    });

    // -----------------------------------------------------------------------
    // E. Customer Due Sale (10 গজ @ 22 = 220, paid 100 Cash, due 120) + বাকি আদায় (120 Cash)
    // -----------------------------------------------------------------------
    await page.goto("/pos");
    await page.evaluate(() =>
      window.localStorage.removeItem("fardin-pos-cart-v1"),
    );
    await page.reload();

    await page.getByRole("button", { name: /সাধারণ ক্রেতা/ }).click();
    await page.getByPlaceholder(/কাস্টমারের নাম বা ফোন/).fill(CUSTOMER_NAME);
    await page.getByRole("button", { name: new RegExp(CUSTOMER_NAME) }).click();

    const posSearch2 = page.getByPlaceholder(/প্রোডাক্ট খুঁজুন|বারকোড/);
    await posSearch2.fill(autoSku);
    await posSearch2.press("Enter");
    const cartLines2 = page.locator("div.rounded-lg.border.bg-muted\\/20.p-2\\.5");
    await expect(cartLines2).toHaveCount(1);
    await cartLines2.nth(0).locator('input:not([type="hidden"])').nth(0).fill("10");

    const paymentAmountInput = page.locator('input[placeholder="0.00"]').last();
    await paymentAmountInput.fill("100");
    await page.getByRole("button", { name: /বিক্রয় সম্পন্ন করুন/ }).click();
    await expect(page.getByText("বিক্রয় সম্পন্ন হয়েছে!")).toBeVisible({
      timeout: 25_000,
    });

    // বাকি আদায় on /customers/[id]
    await page.goto(`/customers/${state.customerId}`);
    await page.getByRole("button", { name: "বাকি আদায়" }).click();
    await expect(page.locator("#pay-amount")).toHaveValue("120.00");
    await page.getByRole("button", { name: "আদায় সংরক্ষণ" }).click();
    await expect(page.getByText("বাকি আদায় সম্পন্ন হয়েছে")).toBeVisible({
      timeout: 25_000,
    });

    const afterCustPay = runDbHelper<InspectState>("inspect", {
      customerId: state.customerId,
    });
    expect(afterCustPay.customerBalance).toBe("0.00");

    // -----------------------------------------------------------------------
    // F. Supplier Payment (পরিশোধ 1800 Cash) on /suppliers/[id]
    // -----------------------------------------------------------------------
    await page.goto(`/suppliers/${state.supplierId}`);
    await page.getByRole("button", { name: "পরিশোধ" }).click();
    await expect(page.locator("#pay-amount")).toHaveValue("1800.00");
    await page.getByRole("button", { name: "পরিশোধ সংরক্ষণ" }).click();
    await expect(page.getByText("পরিশোধ সম্পন্ন হয়েছে")).toBeVisible({
      timeout: 25_000,
    });

    const afterSupPay = runDbHelper<InspectState>("inspect", {
      supplierId: state.supplierId,
    });
    expect(afterSupPay.supplierBalance).toBe("0.00");

    // -----------------------------------------------------------------------
    // G. Operating Expense (৳200 Cash)
    // -----------------------------------------------------------------------
    await page.goto("/expenses");
    await page.getByRole("button", { name: "নতুন খরচ" }).click();
    await page.locator("#exp-amount").fill("200");
    await page.locator("#exp-note").fill(EXPENSE_NOTE);
    await page.getByRole("button", { name: "সংরক্ষণ করুন" }).click();
    await expect(page.getByText(EXPENSE_NOTE)).toBeVisible({ timeout: 25_000 });

    // -----------------------------------------------------------------------
    // H. Employee (12000) + Advance (3000) + Salary with advance adjustment (2000)
    // -----------------------------------------------------------------------
    await page.goto("/employees");
    await page.getByRole("button", { name: "নতুন কর্মচারী" }).click();
    await page.locator("#emp-name").fill(EMPLOYEE_NAME);
    await page.locator("#emp-salary").fill("12000");
    await page.locator("#emp-join").fill("2026-01-01");
    await page.getByRole("button", { name: "সংরক্ষণ করুন" }).click();
    await expect(page.getByText(EMPLOYEE_NAME)).toBeVisible({
      timeout: 25_000,
    });

    const empRow = page.locator("tbody tr", { hasText: EMPLOYEE_NAME }).first();
    await empRow.getByRole("button", { name: "অগ্রিম" }).click();
    await page.locator("#adv-amount").fill("3000");
    await page.getByRole("button", { name: "অগ্রিম প্রদান করুন" }).click();
    await expect(page.getByText(/অগ্রিম প্রদান করা হয়েছে/)).toBeVisible({
      timeout: 25_000,
    });

    await page.goto("/employees/salary");
    const salRow = page.locator("tbody tr", { hasText: EMPLOYEE_NAME }).first();
    await salRow.locator('input[type="number"]').nth(2).fill("2000");
    await salRow.getByRole("button", { name: "বেতন দিন" }).click();
    await expect(salRow.getByText("পরিশোধিত")).toBeVisible({ timeout: 25_000 });

    // -----------------------------------------------------------------------
    // I. Daily Report Verification (/reports?tab=daily)
    // -----------------------------------------------------------------------
    const finalInspect = runDbHelper<InspectState>("inspect", {});
    const afterPnl = finalInspect.pnl;
    const base = state.baselinePnl;

    const delta = (a: string, b: string) =>
      sub(new Decimal(a), new Decimal(b)).toFixed(2);

    expect(delta(afterPnl.grossSales, base.grossSales)).toBe("2600.00");
    expect(delta(afterPnl.saleReturns, base.saleReturns)).toBe("110.00");
    expect(delta(afterPnl.netSales, base.netSales)).toBe("2490.00");
    expect(delta(afterPnl.cogs, base.cogs)).toBe("2280.00");
    expect(delta(afterPnl.grossProfit, base.grossProfit)).toBe("210.00");
    expect(delta(afterPnl.operatingExpenses, base.operatingExpenses)).toBe(
      "200.00",
    );
    expect(delta(afterPnl.salaryExpense, base.salaryExpense)).toBe("12000.00");
    expect(delta(afterPnl.netProfit, base.netProfit)).toBe("-11990.00");

    await page.goto("/reports?tab=daily");
    await expect(
      page.getByText(formatBDTBn(afterPnl.netSales)).first(),
    ).toBeVisible();
    await expect(
      page.getByText(formatBDTBn(afterPnl.netProfit)).first(),
    ).toBeVisible();

    // Verify typography (Noto Sans Bengali + Inter, no monospace) & OWNER Excel exports
    const bodyFont = await page.evaluate(
      () => window.getComputedStyle(document.body).fontFamily,
    );
    expect(bodyFont).toMatch(/Inter/i);
    expect(bodyFont).toMatch(/Noto Sans Bengali/i);
    expect(bodyFont).not.toMatch(/Hind Siliguri|Geist Mono/i);

    const ownerExportRes = await page.request.get("/api/export/products?scope=all");
    expect(ownerExportRes.status()).toBe(200);
    expect(ownerExportRes.headers()["content-type"]).toContain("spreadsheetml");

    expect(errors, `Unexpected browser errors:\n${errors.join("\n")}`).toEqual(
      [],
    );
  });
});
