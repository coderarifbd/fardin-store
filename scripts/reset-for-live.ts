import "dotenv/config";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { db } from "../src/lib/db";

/**
 * Extract safe host & database name from a Postgres URL without EVER exposing
 * credentials (username or password).
 */
function parseSafeDbTarget(rawUrl: string | undefined, label: string): {
  host: string;
  database: string;
} {
  if (!rawUrl || !rawUrl.trim()) {
    throw new Error(`${label} is not set in environment`);
  }
  const parsed = new URL(rawUrl.trim());
  return {
    host: parsed.host,
    database: parsed.pathname.replace(/^\//, "") || "(default)",
  };
}

/**
 * Interactive reset script to wipe ALL demo / test business data before going live.
 *
 * Keeps: units, expense_categories, accounts (balances reset to 0), settings
 * (shop name/logo), walk-in customer ("সাধারণ ক্রেতা", balance 0), and OWNER user(s).
 *
 * Run manually: `npm run reset:live` (or `npx tsx scripts/reset-for-live.ts`)
 */
async function main() {
  const directTarget = parseSafeDbTarget(
    process.env.DIRECT_URL ?? process.env.DATABASE_URL,
    "DIRECT_URL",
  );
  const pooledTarget = process.env.DATABASE_URL
    ? parseSafeDbTarget(process.env.DATABASE_URL, "DATABASE_URL")
    : null;

  console.log("==============================================================");
  console.log("  ফারদিন স্টোর — লাইভ শুরুর আগে ডেটা রিসেট (RESET FOR LIVE)");
  console.log("==============================================================");
  console.log("");
  console.log("সংযুক্ত ডেটাবেস (Connected Database — credentials hidden):");
  console.log(`  DIRECT_URL Host : ${directTarget.host}`);
  console.log(`  Database Name   : ${directTarget.database}`);
  if (pooledTarget && pooledTarget.host !== directTarget.host) {
    console.log(`  DATABASE_URL    : ${pooledTarget.host}`);
  }
  console.log("");

  // Pre-flight counts per table BEFORE asking for confirmation
  const [
    sales,
    saleItems,
    saleReturns,
    saleReturnItems,
    purchases,
    purchaseItems,
    purchaseReturns,
    purchaseReturnItems,
    stockMovements,
    transactions,
    paymentAllocations,
    expenses,
    recurringExpenses,
    salaryPayments,
    salaryAdvanceAdjustments,
    attendances,
    employeeAdvances,
    employees,
    products,
    productUnits,
    categories,
    brands,
    customersToDelete,
    suppliers,
    auditLogs,
    loginAttempts,
    nonOwnerUsers,
    // Kept tables
    keptUnits,
    keptExpenseCategories,
    keptAccounts,
    keptSettings,
    keptWalkInCustomers,
    keptOwners,
  ] = await Promise.all([
    db.sale.count(),
    db.saleItem.count(),
    db.saleReturn.count(),
    db.saleReturnItem.count(),
    db.purchase.count(),
    db.purchaseItem.count(),
    db.purchaseReturn.count(),
    db.purchaseReturnItem.count(),
    db.stockMovement.count(),
    db.transaction.count(),
    db.paymentAllocation.count(),
    db.expense.count(),
    db.recurringExpense.count(),
    db.salaryPayment.count(),
    db.salaryAdvanceAdjustment.count(),
    db.attendance.count(),
    db.employeeAdvance.count(),
    db.employee.count(),
    db.product.count(),
    db.productUnit.count(),
    db.category.count(),
    db.brand.count(),
    db.customer.count({ where: { isWalkIn: false } }),
    db.supplier.count(),
    db.auditLog.count(),
    db.loginAttempt.count(),
    db.user.count({ where: { role: { not: "OWNER" } } }),
    // Kept
    db.unit.count(),
    db.expenseCategory.count(),
    db.account.count(),
    db.setting.count(),
    db.customer.count({ where: { isWalkIn: true } }),
    db.user.count({ where: { role: "OWNER" } }),
  ]);

  const toDeleteRows: Array<[string, number]> = [
    ["sales", sales],
    ["sale_items", saleItems],
    ["sale_returns", saleReturns],
    ["sale_return_items", saleReturnItems],
    ["purchases", purchases],
    ["purchase_items", purchaseItems],
    ["purchase_returns", purchaseReturns],
    ["purchase_return_items", purchaseReturnItems],
    ["stock_movements", stockMovements],
    ["transactions", transactions],
    ["payment_allocations", paymentAllocations],
    ["expenses", expenses],
    ["recurring_expenses", recurringExpenses],
    ["salary_payments", salaryPayments],
    ["salary_advance_adjustments", salaryAdvanceAdjustments],
    ["attendances", attendances],
    ["employee_advances", employeeAdvances],
    ["employees", employees],
    ["products", products],
    ["product_units", productUnits],
    ["categories", categories],
    ["brands", brands],
    ["customers (non-walk-in)", customersToDelete],
    ["suppliers", suppliers],
    ["audit_logs", auditLogs],
    ["login_attempts", loginAttempts],
    ["users (non-OWNER)", nonOwnerUsers],
  ];

  const totalToDelete = toDeleteRows.reduce((sum, [, c]) => sum + c, 0);

  console.log("মুছে ফেলা হবে (WILL BE DELETED):");
  for (const [table, count] of toDeleteRows) {
    console.log(`  - ${table.padEnd(28)} : ${count}`);
  }
  console.log(`  মোট মুছে ফেলা সারি (Total)    : ${totalToDelete}`);
  console.log("");

  console.log("রিসেট ও সংরক্ষিত থাকবে (WILL BE KEPT / RESET TO 0):");
  console.log(`  ✓ units                        : ${keptUnits}`);
  console.log(`  ✓ expense_categories           : ${keptExpenseCategories}`);
  console.log(
    `  ✓ accounts (balance -> 0.00)   : ${keptAccounts}`,
  );
  console.log(
    `  ✓ settings (shop name/logo)    : ${keptSettings}`,
  );
  console.log(
    `  ✓ walk-in customer (bal -> 0)  : ${keptWalkInCustomers}`,
  );
  console.log(`  ✓ OWNER user(s)                : ${keptOwners}`);
  console.log("");

  if (keptOwners === 0) {
    throw new Error(
      "কোনো OWNER ইউজার পাওয়া যায়নি — রিসেট নিরাপদভাবে বাতিল করা হলো।",
    );
  }

  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(
      'উপরের ডেটাবেসের সব ডেমো/টেস্ট ডেটা স্থায়ীভাবে মুছতে ঠিক "RESET" লিখে Enter চাপুন: ',
    );
    if (answer.trim() !== "RESET") {
      console.log("\nবাতিল করা হয়েছে। কোনো ডেটা পরিবর্তন হয়নি।");
      return;
    }
  } finally {
    rl.close();
  }

  console.log("\nএকটি ট্রানজ্যাকশনে ডেটা রিসেট শুরু হচ্ছে...");

  const summary = await db.$transaction(async (tx) => {
    const ownerCount = await tx.user.count({
      where: { role: "OWNER", isActive: true },
    });
    if (ownerCount === 0) {
      throw new Error(
        "কোনো সক্রিয় OWNER ইউজার পাওয়া যায়নি — রিসেট বাতিল করা হলো।",
      );
    }

    // Delete in strict reverse FK dependency order
    const delSalaryAdvanceAdjustments = (
      await tx.salaryAdvanceAdjustment.deleteMany()
    ).count;
    const delSalaryPayments = (await tx.salaryPayment.deleteMany()).count;
    const delEmployeeAdvances = (await tx.employeeAdvance.deleteMany()).count;
    const delAttendances = (await tx.attendance.deleteMany()).count;
    const delEmployees = (await tx.employee.deleteMany()).count;

    const delPaymentAllocations = (await tx.paymentAllocation.deleteMany())
      .count;
    const delExpenses = (await tx.expense.deleteMany()).count;
    const delRecurringExpenses = (await tx.recurringExpense.deleteMany()).count;
    const delTransactions = (await tx.transaction.deleteMany()).count;

    const delSaleRevisions = (await tx.saleRevision.deleteMany()).count;
    const delSaleReturnItems = (await tx.saleReturnItem.deleteMany()).count;
    const delSaleReturns = (await tx.saleReturn.deleteMany()).count;
    const delSaleItems = (await tx.saleItem.deleteMany()).count;
    const delSales = (await tx.sale.deleteMany()).count;

    const delPurchaseRevisions = (await tx.purchaseRevision.deleteMany()).count;
    const delPurchaseReturnItems = (await tx.purchaseReturnItem.deleteMany())
      .count;
    const delPurchaseReturns = (await tx.purchaseReturn.deleteMany()).count;
    const delPurchaseItems = (await tx.purchaseItem.deleteMany()).count;
    const delPurchases = (await tx.purchase.deleteMany()).count;

    const delStockMovements = (await tx.stockMovement.deleteMany()).count;
    const delProductUnits = (await tx.productUnit.deleteMany()).count;
    const delProducts = (await tx.product.deleteMany()).count;
    await tx.counter.upsert({
      where: { key: "product_sku" },
      create: { key: "product_sku", value: 0 },
      update: { value: 0 },
    });

    // Delete child categories first, then parent categories
    const delChildCategories = (
      await tx.category.deleteMany({ where: { parentId: { not: null } } })
    ).count;
    const delParentCategories = (await tx.category.deleteMany()).count;
    const delCategories = delChildCategories + delParentCategories;
    const delBrands = (await tx.brand.deleteMany()).count;

    const delSuppliers = (await tx.supplier.deleteMany()).count;
    const delCustomers = (
      await tx.customer.deleteMany({ where: { isWalkIn: false } })
    ).count;

    // Reset walk-in customer & any remaining supplier/account balances to 0
    const customersReset = (
      await tx.customer.updateMany({
        data: { openingBalance: "0.00", balance: "0.00", isActive: true },
      })
    ).count;

    const suppliersReset = (
      await tx.supplier.updateMany({
        data: { openingBalance: "0.00", balance: "0.00" },
      })
    ).count;

    const accountsReset = (
      await tx.account.updateMany({
        data: { openingBalance: "0.00", balance: "0.00" },
      })
    ).count;

    const delAuditLogs = (await tx.auditLog.deleteMany()).count;
    const delLoginAttempts = (await tx.loginAttempt.deleteMany()).count;
    const delNonOwnerUsers = (
      await tx.user.deleteMany({ where: { role: { not: "OWNER" } } })
    ).count;

    const [
      finalUnits,
      finalExpenseCategories,
      finalAccounts,
      finalSettings,
      finalWalkIn,
      finalOwners,
    ] = await Promise.all([
      tx.unit.count(),
      tx.expenseCategory.count(),
      tx.account.count(),
      tx.setting.count(),
      tx.customer.count({ where: { isWalkIn: true } }),
      tx.user.count({ where: { role: "OWNER" } }),
    ]);

    return {
      deleted: {
        sales: delSales,
        sale_items: delSaleItems,
        sale_revisions: delSaleRevisions,
        sale_returns: delSaleReturns,
        sale_return_items: delSaleReturnItems,
        purchases: delPurchases,
        purchase_items: delPurchaseItems,
        purchase_revisions: delPurchaseRevisions,
        purchase_returns: delPurchaseReturns,
        purchase_return_items: delPurchaseReturnItems,
        stock_movements: delStockMovements,
        transactions: delTransactions,
        payment_allocations: delPaymentAllocations,
        expenses: delExpenses,
        recurring_expenses: delRecurringExpenses,
        salary_payments: delSalaryPayments,
        salary_advance_adjustments: delSalaryAdvanceAdjustments,
        attendances: delAttendances,
        employee_advances: delEmployeeAdvances,
        employees: delEmployees,
        products: delProducts,
        product_units: delProductUnits,
        categories: delCategories,
        brands: delBrands,
        customers: delCustomers,
        suppliers: delSuppliers,
        audit_logs: delAuditLogs,
        login_attempts: delLoginAttempts,
        non_owner_users: delNonOwnerUsers,
      },
      reset: {
        accounts: accountsReset,
        customers: customersReset,
        suppliers: suppliersReset,
      },
      kept: {
        units: finalUnits,
        expense_categories: finalExpenseCategories,
        accounts: finalAccounts,
        settings: finalSettings,
        walk_in_customer: finalWalkIn,
        owner_users: finalOwners,
      },
    };
  });

  const totalDeleted = Object.values(summary.deleted).reduce(
    (sum, n) => sum + n,
    0,
  );

  console.log("\n✓ রিসেট সফলভাবে সম্পন্ন হয়েছে! সারসংক্ষেপ:");
  console.log("--------------------------------------------------------------");
  console.log(`Target Host: ${directTarget.host} / ${directTarget.database}`);
  console.log(`মোট মুছে ফেলা সারি (Total Deleted): ${totalDeleted}`);
  for (const [k, v] of Object.entries(summary.deleted)) {
    if (v > 0) console.log(`  - ${k}: ${v}`);
  }
  console.log("ব্যালেন্স রিসেট (= ৳ 0.00):");
  console.log(`  - Accounts : ${summary.reset.accounts}`);
  console.log(`  - Customers: ${summary.reset.customers}`);
  console.log(`  - Suppliers: ${summary.reset.suppliers}`);
  console.log("সংরক্ষিত আছে (Kept):");
  console.log(`  - Units              : ${summary.kept.units}`);
  console.log(`  - Expense Categories : ${summary.kept.expense_categories}`);
  console.log(`  - Accounts           : ${summary.kept.accounts}`);
  console.log(`  - Settings           : ${summary.kept.settings}`);
  console.log(`  - Walk-in Customer   : ${summary.kept.walk_in_customer}`);
  console.log(`  - OWNER Users        : ${summary.kept.owner_users}`);
  console.log("--------------------------------------------------------------");
  console.log("এখন আপনার দোকান লাইভ ব্যবহারের জন্য প্রস্তুত।");
}

main()
  .catch((err) => {
    console.error("রিসেট ব্যর্থ হয়েছে:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await db.$disconnect();
  });
