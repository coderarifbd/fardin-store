import JSZip from "jszip";
import { formatInTimeZone } from "date-fns-tz";
import { db } from "@/lib/db";
import { DHAKA_TZ, dhakaNow } from "@/lib/dates";
import { writeAuditLog } from "@/lib/services/audit";

export const BACKUP_APP_VERSION = "0.1.0";

export const BACKUP_TABLE_NAMES = [
  "users",
  "settings",
  "counters",
  "units",
  "categories",
  "brands",
  "products",
  "product_units",
  "suppliers",
  "customers",
  "accounts",
  "expense_categories",
  "recurring_expenses",
  "purchases",
  "purchase_items",
  "sales",
  "sale_items",
  "sale_returns",
  "sale_return_items",
  "purchase_returns",
  "purchase_return_items",
  "stock_movements",
  "transactions",
  "payment_allocations",
  "expenses",
  "employees",
  "attendances",
  "salary_payments",
  "employee_advances",
  "salary_advance_adjustments",
  "audit_logs",
] as const;

export type BackupTableName = (typeof BACKUP_TABLE_NAMES)[number];

export interface BackupManifest {
  app: string;
  appVersion: string;
  exportedAt: string;
  exportedAtDhaka: string;
  includesPasswordHash: false;
  rowCounts: Record<BackupTableName, number>;
}

export interface BackupArchiveResult {
  buffer: Buffer;
  filename: string;
  manifest: BackupManifest;
}

export interface RestoreBackupResult {
  restoredCounts: Partial<Record<BackupTableName, number>>;
  totalRowsRestored: number;
}

export interface BackupDatabaseSummary {
  isEmptyForRestore: boolean;
  counts: {
    products: number;
    sales: number;
    purchases: number;
    customers: number;
    suppliers: number;
    transactions: number;
    expenses: number;
    employees: number;
  };
}

export async function getBackupDatabaseSummary(
  prismaClient: typeof db = db,
): Promise<BackupDatabaseSummary> {
  const [
    products,
    sales,
    purchases,
    customers,
    suppliers,
    transactions,
    expenses,
    employees,
  ] = await Promise.all([
    prismaClient.product.count(),
    prismaClient.sale.count(),
    prismaClient.purchase.count(),
    prismaClient.customer.count({ where: { isWalkIn: false } }),
    prismaClient.supplier.count(),
    prismaClient.transaction.count(),
    prismaClient.expense.count(),
    prismaClient.employee.count(),
  ]);

  const isEmptyForRestore =
    products === 0 &&
    sales === 0 &&
    purchases === 0 &&
    customers === 0 &&
    suppliers === 0 &&
    transactions === 0 &&
    expenses === 0 &&
    employees === 0;

  return {
    isEmptyForRestore,
    counts: {
      products,
      sales,
      purchases,
      customers,
      suppliers,
      transactions,
      expenses,
      employees,
    },
  };
}

export async function createBackupZipBuffer(
  prismaClient: typeof db = db,
): Promise<BackupArchiveResult> {
  const now = dhakaNow();

  const [
    users,
    settings,
    counters,
    units,
    categories,
    brands,
    products,
    product_units,
    suppliers,
    customers,
    accounts,
    expense_categories,
    recurring_expenses,
    purchases,
    purchase_items,
    sales,
    sale_items,
    sale_returns,
    sale_return_items,
    purchase_returns,
    purchase_return_items,
    stock_movements,
    transactions,
    payment_allocations,
    expenses,
    employees,
    attendances,
    salary_payments,
    employee_advances,
    salary_advance_adjustments,
    audit_logs,
  ] = await Promise.all([
    // SECURITY: explicitly select safe fields and NEVER include passwordHash
    prismaClient.user.findMany({
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prismaClient.setting.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.counter.findMany({ orderBy: { key: "asc" } }),
    prismaClient.unit.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.category.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.brand.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.product.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.productUnit.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.supplier.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.customer.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.account.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.expenseCategory.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.recurringExpense.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.purchase.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.purchaseItem.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.sale.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.saleItem.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.saleReturn.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.saleReturnItem.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.purchaseReturn.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.purchaseReturnItem.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.stockMovement.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.transaction.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.paymentAllocation.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.expense.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.employee.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.attendance.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.salaryPayment.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.employeeAdvance.findMany({ orderBy: { createdAt: "asc" } }),
    prismaClient.salaryAdvanceAdjustment.findMany({
      orderBy: { createdAt: "asc" },
    }),
    prismaClient.auditLog.findMany({ orderBy: { createdAt: "asc" } }),
  ]);

  const tables: Record<BackupTableName, unknown[]> = {
    users,
    settings,
    counters,
    units,
    categories,
    brands,
    products,
    product_units,
    suppliers,
    customers,
    accounts,
    expense_categories,
    recurring_expenses,
    purchases,
    purchase_items,
    sales,
    sale_items,
    sale_returns,
    sale_return_items,
    purchase_returns,
    purchase_return_items,
    stock_movements,
    transactions,
    payment_allocations,
    expenses,
    employees,
    attendances,
    salary_payments,
    employee_advances,
    salary_advance_adjustments,
    audit_logs,
  };

  const rowCounts = {} as Record<BackupTableName, number>;
  const zip = new JSZip();

  for (const name of BACKUP_TABLE_NAMES) {
    const rows = tables[name];
    rowCounts[name] = rows.length;
    zip.file(`data/${name}.json`, JSON.stringify(rows, null, 2));
  }

  const manifest: BackupManifest = {
    app: "fardin-store",
    appVersion: BACKUP_APP_VERSION,
    exportedAt: now.toISOString(),
    exportedAtDhaka: formatInTimeZone(now, DHAKA_TZ, "yyyy-MM-dd HH:mm:ss zzz"),
    includesPasswordHash: false,
    rowCounts,
  };

  zip.file("manifest.json", JSON.stringify(manifest, null, 2));

  const buffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 6 },
  });

  const stamp = formatInTimeZone(now, DHAKA_TZ, "yyyyMMdd-HHmmss");
  return {
    buffer,
    filename: `fardin-store-backup-${stamp}.zip`,
    manifest,
  };
}

function reviveDates<T extends Record<string, unknown>>(
  row: T,
  dateFields: readonly string[],
): T {
  const copy: Record<string, unknown> = { ...row };
  for (const f of dateFields) {
    const val = copy[f];
    if (typeof val === "string" && val.length > 0) {
      copy[f] = new Date(val);
    }
  }
  return copy as T;
}

const COMMON_DATES = ["createdAt", "updatedAt"] as const;

export async function restoreBackupFromZip(
  zipBuffer: Buffer | Uint8Array,
  confirmation: string,
  actorId: string,
  prismaClient: typeof db = db,
): Promise<RestoreBackupResult> {
  if (confirmation.trim() !== "RESTORE") {
    throw new Error('রিস্টোর নিশ্চিত করতে ঠিক "RESTORE" টাইপ করুন');
  }

  const summary = await getBackupDatabaseSummary(prismaClient);
  if (!summary.isEmptyForRestore) {
    throw new Error(
      "ডেটাবেস খালি নয়! জরুরি রিস্টোর শুধুমাত্র একটি খালি (Empty) ডেটাবেসে চালানো যাবে।",
    );
  }

  const zip = await JSZip.loadAsync(zipBuffer);
  const manifestFile = zip.file("manifest.json");
  if (!manifestFile) {
    throw new Error("অবৈধ ব্যাকআপ ফাইল: manifest.json পাওয়া যায়নি");
  }

  const manifestRaw = JSON.parse(
    await manifestFile.async("string"),
  ) as Partial<BackupManifest>;
  if (manifestRaw.app !== "fardin-store") {
    throw new Error("এই ব্যাকআপ ফাইলটি ফারদিন স্টোরের নয়");
  }

  const readTable = async <T extends Record<string, unknown>>(
    name: BackupTableName,
  ): Promise<T[]> => {
    const f = zip.file(`data/${name}.json`);
    if (!f) return [];
    const parsed = JSON.parse(await f.async("string"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  };

  const [
    users,
    settings,
    counters,
    units,
    categories,
    brands,
    products,
    product_units,
    suppliers,
    customers,
    accounts,
    expense_categories,
    recurring_expenses,
    purchases,
    purchase_items,
    sales,
    sale_items,
    sale_returns,
    sale_return_items,
    purchase_returns,
    purchase_return_items,
    stock_movements,
    transactions,
    payment_allocations,
    expenses,
    employees,
    attendances,
    salary_payments,
    employee_advances,
    salary_advance_adjustments,
    audit_logs,
  ] = await Promise.all(BACKUP_TABLE_NAMES.map((n) => readTable(n)));

  return prismaClient.$transaction(async (tx) => {
    const restoredCounts: Partial<Record<BackupTableName, number>> = {};
    let totalRowsRestored = 0;

    // 1. Users (create missing users with locked placeholder hash — owner resets passwords via /users)
    if (users.length > 0) {
      const existingUsers = await tx.user.findMany({
        select: { id: true, phone: true },
      });
      const existingIds = new Set(existingUsers.map((u) => u.id));
      const existingPhones = new Set(existingUsers.map((u) => u.phone));
      const toCreate = users
        .filter(
          (u) =>
            !existingIds.has(String(u.id)) &&
            !existingPhones.has(String(u.phone)),
        )
        .map((u) => ({
          ...reviveDates(u, COMMON_DATES),
          passwordHash: "!RESTORED_PASSWORD_RESET_REQUIRED!",
          isActive: false,
        }));
      if (toCreate.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await tx.user.createMany({ data: toCreate as any, skipDuplicates: true });
        restoredCounts.users = toCreate.length;
        totalRowsRestored += toCreate.length;
      }
    }

    // 2. Settings & Counters
    if (settings.length > 0) {
      await tx.setting.deleteMany();
      const rows = settings.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.setting.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.settings = rows.length;
      totalRowsRestored += rows.length;
    }

    if (counters.length > 0) {
      await tx.counter.deleteMany();
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.counter.createMany({ data: counters as any, skipDuplicates: true });
      restoredCounts.counters = counters.length;
      totalRowsRestored += counters.length;
    }

    // 3. Base catalogs (replace seeded defaults cleanly since DB has no business data)
    if (units.length > 0) {
      await tx.unit.deleteMany();
      const rows = units.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.unit.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.units = rows.length;
      totalRowsRestored += rows.length;
    }

    if (categories.length > 0) {
      const parents = categories
        .filter((c) => !c.parentId)
        .map((r) => reviveDates(r, COMMON_DATES));
      const children = categories
        .filter((c) => Boolean(c.parentId))
        .map((r) => reviveDates(r, COMMON_DATES));
      if (parents.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await tx.category.createMany({ data: parents as any, skipDuplicates: true });
      }
      if (children.length > 0) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await tx.category.createMany({ data: children as any, skipDuplicates: true });
      }
      restoredCounts.categories = categories.length;
      totalRowsRestored += categories.length;
    }

    if (brands.length > 0) {
      const rows = brands.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.brand.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.brands = rows.length;
      totalRowsRestored += rows.length;
    }

    if (products.length > 0) {
      const rows = products.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.product.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.products = rows.length;
      totalRowsRestored += rows.length;
    }

    if (product_units.length > 0) {
      const rows = product_units.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.productUnit.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.product_units = rows.length;
      totalRowsRestored += rows.length;
    }

    if (suppliers.length > 0) {
      const rows = suppliers.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.supplier.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.suppliers = rows.length;
      totalRowsRestored += rows.length;
    }

    if (customers.length > 0) {
      await tx.customer.deleteMany();
      const rows = customers.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.customer.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.customers = rows.length;
      totalRowsRestored += rows.length;
    }

    if (accounts.length > 0) {
      await tx.account.deleteMany();
      const rows = accounts.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.account.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.accounts = rows.length;
      totalRowsRestored += rows.length;
    }

    if (expense_categories.length > 0) {
      await tx.expenseCategory.deleteMany();
      const rows = expense_categories.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.expenseCategory.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.expense_categories = rows.length;
      totalRowsRestored += rows.length;
    }

    if (recurring_expenses.length > 0) {
      const rows = recurring_expenses.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.recurringExpense.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.recurring_expenses = rows.length;
      totalRowsRestored += rows.length;
    }

    // 4. Financial documents & movements
    if (purchases.length > 0) {
      const rows = purchases.map((r) => reviveDates(r, [...COMMON_DATES, "date"]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.purchase.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.purchases = rows.length;
      totalRowsRestored += rows.length;
    }
    if (purchase_items.length > 0) {
      const rows = purchase_items.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.purchaseItem.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.purchase_items = rows.length;
      totalRowsRestored += rows.length;
    }
    if (sales.length > 0) {
      const rows = sales.map((r) => reviveDates(r, [...COMMON_DATES, "date"]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.sale.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.sales = rows.length;
      totalRowsRestored += rows.length;
    }
    if (sale_items.length > 0) {
      const rows = sale_items.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.saleItem.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.sale_items = rows.length;
      totalRowsRestored += rows.length;
    }
    if (sale_returns.length > 0) {
      const rows = sale_returns.map((r) => reviveDates(r, [...COMMON_DATES, "date"]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.saleReturn.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.sale_returns = rows.length;
      totalRowsRestored += rows.length;
    }
    if (sale_return_items.length > 0) {
      const rows = sale_return_items.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.saleReturnItem.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.sale_return_items = rows.length;
      totalRowsRestored += rows.length;
    }
    if (purchase_returns.length > 0) {
      const rows = purchase_returns.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.purchaseReturn.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.purchase_returns = rows.length;
      totalRowsRestored += rows.length;
    }
    if (purchase_return_items.length > 0) {
      const rows = purchase_return_items.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.purchaseReturnItem.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.purchase_return_items = rows.length;
      totalRowsRestored += rows.length;
    }
    if (stock_movements.length > 0) {
      const rows = stock_movements.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.stockMovement.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.stock_movements = rows.length;
      totalRowsRestored += rows.length;
    }
    if (transactions.length > 0) {
      const rows = transactions.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date", "cancelledAt"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.transaction.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.transactions = rows.length;
      totalRowsRestored += rows.length;
    }
    if (payment_allocations.length > 0) {
      const rows = payment_allocations.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.paymentAllocation.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.payment_allocations = rows.length;
      totalRowsRestored += rows.length;
    }
    if (expenses.length > 0) {
      const rows = expenses.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date", "cancelledAt"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.expense.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.expenses = rows.length;
      totalRowsRestored += rows.length;
    }

    // 5. HR
    if (employees.length > 0) {
      const rows = employees.map((r) =>
        reviveDates(r, [...COMMON_DATES, "joinDate"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.employee.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.employees = rows.length;
      totalRowsRestored += rows.length;
    }
    if (attendances.length > 0) {
      const rows = attendances.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.attendance.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.attendances = rows.length;
      totalRowsRestored += rows.length;
    }
    if (salary_payments.length > 0) {
      const rows = salary_payments.map((r) =>
        reviveDates(r, [...COMMON_DATES, "paidAt", "cancelledAt"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.salaryPayment.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.salary_payments = rows.length;
      totalRowsRestored += rows.length;
    }
    if (employee_advances.length > 0) {
      const rows = employee_advances.map((r) =>
        reviveDates(r, [...COMMON_DATES, "date"]),
      );
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.employeeAdvance.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.employee_advances = rows.length;
      totalRowsRestored += rows.length;
    }
    if (salary_advance_adjustments.length > 0) {
      const rows = salary_advance_adjustments.map((r) =>
        reviveDates(r, COMMON_DATES),
      );
      await tx.salaryAdvanceAdjustment.createMany({
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data: rows as any,
        skipDuplicates: true,
      });
      restoredCounts.salary_advance_adjustments = rows.length;
      totalRowsRestored += rows.length;
    }

    // 6. Historical Audit Logs
    if (audit_logs.length > 0) {
      const rows = audit_logs.map((r) => reviveDates(r, COMMON_DATES));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await tx.auditLog.createMany({ data: rows as any, skipDuplicates: true });
      restoredCounts.audit_logs = rows.length;
      totalRowsRestored += rows.length;
    }

    await writeAuditLog(tx, {
      userId: actorId,
      action: "BACKUP_RESTORE",
      entity: "Database",
      entityId: `restore-${Date.now()}`,
      after: {
        sourceExportedAt: manifestRaw.exportedAt ?? null,
        totalRowsRestored,
      },
    });

    return {
      restoredCounts,
      totalRowsRestored,
    };
  }, { maxWait: 20_000, timeout: 120_000 });
}
