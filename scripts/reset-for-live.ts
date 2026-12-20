import "dotenv/config";
import readline from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";
import { db } from "../src/lib/db";

/**
 * Interactive reset script to wipe ALL demo / test business data before going live.
 * Keeps: units, expense_categories, accounts (balances reset to 0), settings,
 * walk-in customer ("সাধারণ ক্রেতা", balance 0), and OWNER user(s).
 *
 * Run manually: `npm run reset:live` (or `npx tsx scripts/reset-for-live.ts`)
 */
async function main() {
  console.log("==============================================================");
  console.log("  ফারদিন স্টোর — লাইভ শুরুর আগে ডেটা রিসেট (RESET FOR LIVE)");
  console.log("==============================================================");
  console.log("");
  console.log("সতর্কতা / WARNING:");
  console.log(
    "এটি সব ডেমো ও টেস্ট ব্যবসায়িক ডেটা স্থায়ীভাবে মুছে ফেলবে:",
  );
  console.log(
    "  - বিক্রয়, ক্রয়, ফেরত (Sale/Purchase/Returns)",
  );
  console.log(
    "  - স্টক মুভমেন্ট, লেনদেন, পেমেন্ট অ্যালোকেশন, খরচ, নিয়মিত খরচ",
  );
  console.log(
    "  - কর্মচারী, হাজিরা, অগ্রিম, বেতন",
  );
  console.log(
    "  - সব প্রোডাক্ট, ক্যাটাগরি, ব্র্যান্ড, কাস্টমার (সাধারণ ক্রেতা বাদে), সাপ্লায়ার",
  );
  console.log(
    "  - অডিট লগ, লগইন প্রচেষ্টা এবং নন-OWNER টেস্ট ইউজার",
  );
  console.log("");
  console.log("অক্ষত থাকবে (PRESERVED):");
  console.log("  ✓ ইউনিট (units)");
  console.log("  ✓ খরচের খাত (expense_categories)");
  console.log("  ✓ অ্যাকাউন্ট (accounts — ব্যালেন্স ০.০০ এ রিসেট হবে)");
  console.log("  ✓ দোকানের সেটিংস (settings)");
  console.log("  ✓ সাধারণ ক্রেতা (walk-in customer — ব্যালেন্স ০.০০)");
  console.log("  ✓ OWNER ইউজার (users where role = OWNER)");
  console.log("");

  const rl = readline.createInterface({ input, output });
  try {
    const answer = await rl.question(
      'সব ডেমো/টেস্ট ডেটা মুছতে নিশ্চিত হলে ঠিক "RESET" লিখে Enter চাপুন: ',
    );
    if (answer.trim() !== "RESET") {
      console.log("\nবাতিল করা হয়েছে। কোনো ডেটা পরিবর্তন হয়নি।");
      return;
    }
  } finally {
    rl.close();
  }

  console.log("\nডেটা রিসেট শুরু হচ্ছে...");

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
    const salaryAdvanceAdjustments = (
      await tx.salaryAdvanceAdjustment.deleteMany()
    ).count;
    const salaryPayments = (await tx.salaryPayment.deleteMany()).count;
    const employeeAdvances = (await tx.employeeAdvance.deleteMany()).count;
    const attendances = (await tx.attendance.deleteMany()).count;
    const employees = (await tx.employee.deleteMany()).count;

    const paymentAllocations = (await tx.paymentAllocation.deleteMany()).count;
    const expenses = (await tx.expense.deleteMany()).count;
    const recurringExpenses = (await tx.recurringExpense.deleteMany()).count;
    const transactions = (await tx.transaction.deleteMany()).count;

    const saleReturnItems = (await tx.saleReturnItem.deleteMany()).count;
    const saleReturns = (await tx.saleReturn.deleteMany()).count;
    const saleItems = (await tx.saleItem.deleteMany()).count;
    const sales = (await tx.sale.deleteMany()).count;

    const purchaseReturnItems = (await tx.purchaseReturnItem.deleteMany())
      .count;
    const purchaseReturns = (await tx.purchaseReturn.deleteMany()).count;
    const purchaseItems = (await tx.purchaseItem.deleteMany()).count;
    const purchases = (await tx.purchase.deleteMany()).count;

    const stockMovements = (await tx.stockMovement.deleteMany()).count;
    const productUnits = (await tx.productUnit.deleteMany()).count;
    const products = (await tx.product.deleteMany()).count;

    // Delete child categories first, then parent categories
    await tx.category.deleteMany({ where: { parentId: { not: null } } });
    const categories = (await tx.category.deleteMany()).count;
    const brands = (await tx.brand.deleteMany()).count;

    const suppliers = (await tx.supplier.deleteMany()).count;
    const customers = (
      await tx.customer.deleteMany({ where: { isWalkIn: false } })
    ).count;

    // Reset walk-in customer balance to 0
    await tx.customer.updateMany({
      where: { isWalkIn: true },
      data: { openingBalance: "0.00", balance: "0.00", isActive: true },
    });

    // Reset all account balances to 0
    const accountsReset = (
      await tx.account.updateMany({
        data: { openingBalance: "0.00", balance: "0.00" },
      })
    ).count;

    const auditLogs = (await tx.auditLog.deleteMany()).count;
    const loginAttempts = (await tx.loginAttempt.deleteMany()).count;
    const nonOwnerUsers = (
      await tx.user.deleteMany({ where: { role: { not: "OWNER" } } })
    ).count;

    const [
      keptUnits,
      keptExpenseCategories,
      keptAccounts,
      keptSettings,
      keptOwners,
    ] = await Promise.all([
      tx.unit.count(),
      tx.expenseCategory.count(),
      tx.account.count(),
      tx.setting.count(),
      tx.user.count({ where: { role: "OWNER" } }),
    ]);

    return {
      deleted: {
        sales,
        saleItems,
        saleReturns,
        saleReturnItems,
        purchases,
        purchaseItems,
        purchaseReturns,
        purchaseReturnItems,
        stockMovements,
        products,
        productUnits,
        categories,
        brands,
        customers,
        suppliers,
        transactions,
        paymentAllocations,
        expenses,
        recurringExpenses,
        employees,
        attendances,
        employeeAdvances,
        salaryPayments,
        salaryAdvanceAdjustments,
        auditLogs,
        loginAttempts,
        nonOwnerUsers,
      },
      accountsReset,
      kept: {
        units: keptUnits,
        expenseCategories: keptExpenseCategories,
        accounts: keptAccounts,
        settings: keptSettings,
        owners: keptOwners,
      },
    };
  });

  console.log("\n✓ রিসেট সফলভাবে সম্পন্ন হয়েছে! সারসংক্ষেপ:");
  console.log("--------------------------------------------------------------");
  console.log("মুছে ফেলা হয়েছে (Deleted):");
  for (const [k, v] of Object.entries(summary.deleted)) {
    if (v > 0) console.log(`  - ${k}: ${v}`);
  }
  console.log(`রিসেটকৃত অ্যাকাউন্ট ব্যালেন্স (= ৳ 0.00): ${summary.accountsReset}`);
  console.log("সংরক্ষিত আছে (Kept):");
  console.log(`  - Units: ${summary.kept.units}`);
  console.log(`  - Expense Categories: ${summary.kept.expenseCategories}`);
  console.log(`  - Accounts: ${summary.kept.accounts}`);
  console.log(`  - Settings: ${summary.kept.settings}`);
  console.log(`  - OWNER Users: ${summary.kept.owners}`);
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
