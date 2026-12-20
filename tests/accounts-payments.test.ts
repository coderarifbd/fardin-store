import { describe, expect, it, vi } from "vitest";
import Decimal from "decimal.js";
import type { db } from "@/lib/db";
import {
  checkBalanceIntegrity,
  recordOwnerCapital,
  TRANSFER_FEE_CATEGORY_NAME,
  transferBetweenAccounts,
} from "@/lib/services/accounts";
import {
  allocateFifoInvoices,
  cancelPayment,
  paySupplier,
  receiveCustomerPayment,
} from "@/lib/services/payments";

function createFinanceMockDb(options?: {
  cashBalance?: string;
  bankBalance?: string;
  customerOpening?: string;
  customerBalance?: string;
  supplierOpening?: string;
  supplierBalance?: string;
  dueSales?: Array<{ id: string; invoiceNo: string; total: string; paid: string; due: string }>;
  duePurchases?: Array<{ id: string; invoiceNo: string; total: string; paid: string; due: string }>;
}) {
  const cashOpening = options?.cashBalance ?? "0.00";
  const bankOpening = options?.bankBalance ?? "0.00";
  const custOpening = options?.customerOpening ?? "500.00";
  const custBal = options?.customerBalance ?? custOpening;
  const supOpening = options?.supplierOpening ?? "1800.00";
  const supBal = options?.supplierBalance ?? supOpening;

  const state = {
    accounts: new Map([
      [
        "acc-cash",
        {
          id: "acc-cash",
          name: "ক্যাশ",
          type: "CASH" as const,
          openingBalance: cashOpening,
          balance: cashOpening,
          isActive: true,
        },
      ],
      [
        "acc-bank",
        {
          id: "acc-bank",
          name: "ব্যাংক",
          type: "BANK" as const,
          openingBalance: bankOpening,
          balance: bankOpening,
          isActive: true,
        },
      ],
    ]),
    customers: new Map([
      [
        "cust-1",
        {
          id: "cust-1",
          name: "করিম ইলেকট্রিশিয়ান",
          phone: "01712345678",
          address: "মিরপুর",
          openingBalance: custOpening,
          balance: custBal,
          isWalkIn: false,
          isActive: true,
        },
      ],
    ]),
    suppliers: new Map([
      [
        "sup-1",
        {
          id: "sup-1",
          name: "বিআরবি ডিলার",
          phone: "01812345678",
          address: "নবাবপুর",
          openingBalance: supOpening,
          balance: supBal,
          isActive: true,
        },
      ],
    ]),
    sales: (options?.dueSales ?? []).map((s) => ({
      ...s,
      customerId: "cust-1",
      status: "POSTED",
    })),
    purchases: (options?.duePurchases ?? []).map((p) => ({
      ...p,
      supplierId: "sup-1",
      status: "POSTED",
    })),
    saleReturns: [] as Array<{ total: string; sale: { customerId: string } }>,
    purchaseReturns: [] as Array<{ total: string; purchase: { supplierId: string } }>,
    expenseCategories: new Map<string, { id: string; name: string }>(),
    expenses: [] as Array<Record<string, unknown>>,
    paymentAllocations: [] as Array<{
      id: string;
      transactionId: string;
      saleId: string | null;
      purchaseId: string | null;
      amount: string;
    }>,
    transactions: [] as Array<{
      id: string;
      accountId: string;
      date: Date;
      direction: "IN" | "OUT";
      amount: string;
      category: string;
      status: "POSTED" | "CANCELLED";
      cancelledAt?: Date | null;
      cancelReason?: string | null;
      refType: string | null;
      refId: string | null;
      partyType: "CUSTOMER" | "SUPPLIER" | null;
      partyId: string | null;
      note: string | null;
      createdById: string;
    }>,
    auditLogs: [] as Array<Record<string, unknown>>,
  };

  let idSeq = 1;

  const mockTx = {
    account: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.accounts.get(where.id) ?? null;
      }),
      findMany: vi.fn().mockImplementation(async () => {
        return Array.from(state.accounts.values());
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const acc = state.accounts.get(where.id);
        if (acc && data.balance !== undefined) acc.balance = data.balance;
        return acc;
      }),
    },
    customer: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.customers.get(where.id) ?? null;
      }),
      findMany: vi.fn().mockImplementation(async () => {
        return Array.from(state.customers.values());
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const c = state.customers.get(where.id);
        if (c && data.balance !== undefined) c.balance = data.balance;
        return c;
      }),
    },
    supplier: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.suppliers.get(where.id) ?? null;
      }),
      findMany: vi.fn().mockImplementation(async () => {
        return Array.from(state.suppliers.values());
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const s = state.suppliers.get(where.id);
        if (s && data.balance !== undefined) s.balance = data.balance;
        return s;
      }),
    },
    sale: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.sales.find((s) => s.id === where.id) ?? null;
      }),
      findMany: vi.fn().mockImplementation(async ({ where }) => {
        return state.sales.filter((s) => {
          if (where?.customerId && s.customerId !== where.customerId) return false;
          if (where?.status && s.status !== where.status) return false;
          if (where?.due?.gt !== undefined && Number(s.due) <= where.due.gt) return false;
          return true;
        });
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const s = state.sales.find((x) => x.id === where.id);
        if (s) {
          if (data.paid !== undefined) s.paid = data.paid;
          if (data.due !== undefined) s.due = data.due;
        }
        return s;
      }),
    },
    purchase: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.purchases.find((p) => p.id === where.id) ?? null;
      }),
      findMany: vi.fn().mockImplementation(async ({ where }) => {
        return state.purchases.filter((p) => {
          if (where?.supplierId && p.supplierId !== where.supplierId) return false;
          if (where?.status && p.status !== where.status) return false;
          if (where?.due?.gt !== undefined && Number(p.due) <= where.due.gt) return false;
          return true;
        });
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const p = state.purchases.find((x) => x.id === where.id);
        if (p) {
          if (data.paid !== undefined) p.paid = data.paid;
          if (data.due !== undefined) p.due = data.due;
        }
        return p;
      }),
    },
    saleReturn: {
      findMany: vi.fn().mockImplementation(async () => state.saleReturns),
    },
    purchaseReturn: {
      findMany: vi.fn().mockImplementation(async () => state.purchaseReturns),
    },
    expenseCategory: {
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        return state.expenseCategories.get(where.name) ?? null;
      }),
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `ecat-${idSeq++}`, name: data.name };
        state.expenseCategories.set(data.name, row);
        return row;
      }),
    },
    expense: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = { id: `exp-${idSeq++}`, ...data };
        state.expenses.push(row);
        return row;
      }),
    },
    paymentAllocation: {
      createMany: vi.fn().mockImplementation(async ({ data }) => {
        for (const item of data) {
          state.paymentAllocations.push({
            id: `palloc-${idSeq++}`,
            transactionId: item.transactionId,
            saleId: item.saleId ?? null,
            purchaseId: item.purchaseId ?? null,
            amount: item.amount,
          });
        }
        return { count: data.length };
      }),
    },
    transaction: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        const row = {
          id: `txn-${idSeq++}`,
          status: "POSTED" as const,
          cancelledAt: null,
          cancelReason: null,
          refType: null,
          refId: null,
          partyType: null,
          partyId: null,
          note: null,
          ...data,
        };
        state.transactions.push(row);
        return row;
      }),
      findUnique: vi.fn().mockImplementation(async ({ where }) => {
        const t = state.transactions.find((x) => x.id === where.id);
        if (!t) return null;
        return {
          ...t,
          account: state.accounts.get(t.accountId),
          allocations: state.paymentAllocations.filter(
            (a) => a.transactionId === t.id,
          ),
        };
      }),
      findMany: vi.fn().mockImplementation(async ({ where }) => {
        return state.transactions.filter((t) => {
          if (where?.status && t.status !== where.status) return false;
          if (where?.partyType && t.partyType !== where.partyType) return false;
          if (where?.partyId?.not === null && t.partyId === null) return false;
          return true;
        });
      }),
      update: vi.fn().mockImplementation(async ({ where, data }) => {
        const t = state.transactions.find((x) => x.id === where.id);
        if (t) {
          if (data.status !== undefined) t.status = data.status;
          if (data.cancelledAt !== undefined) t.cancelledAt = data.cancelledAt;
          if (data.cancelReason !== undefined) t.cancelReason = data.cancelReason;
          if (data.note !== undefined) t.note = data.note;
        }
        return t;
      }),
      groupBy: vi.fn().mockImplementation(async ({ where } = {}) => {
        const map = new Map<string, { accountId: string; direction: "IN" | "OUT"; sum: Decimal }>();
        for (const t of state.transactions) {
          if (where?.status && t.status !== where.status) continue;
          const key = `${t.accountId}::${t.direction}`;
          const prev = map.get(key) ?? {
            accountId: t.accountId,
            direction: t.direction,
            sum: new Decimal(0),
          };
          prev.sum = prev.sum.plus(t.amount);
          map.set(key, prev);
        }
        return Array.from(map.values()).map((v) => ({
          accountId: v.accountId,
          direction: v.direction,
          _sum: { amount: v.sum.toFixed(2) },
        }));
      }),
    },
    auditLog: {
      create: vi.fn().mockImplementation(async ({ data }) => {
        state.auditLogs.push(data);
        return { id: `audit-${idSeq++}`, ...data };
      }),
    },
  };

  const mockPrisma = {
    ...mockTx,
    $transaction: vi.fn().mockImplementation(async (fn) => fn(mockTx)),
  } as unknown as typeof db;

  return { state, mockPrisma };
}

describe("phase 9: accounts, payments, dues, and integrity", () => {
  it("owner invest 10000 to Cash -> Cash +10000, not counted as sale", async () => {
    const { state, mockPrisma } = createFinanceMockDb({ cashBalance: "0.00" });

    const res = await recordOwnerCapital(
      {
        accountId: "acc-cash",
        type: "OWNER_INVEST",
        amount: "10000",
        date: "2026-12-20",
        note: "শুরুর মূলধন",
      },
      "user-owner",
      mockPrisma,
    );

    expect(res.newBalance).toBe("10000.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("10000.00");
    expect(state.sales).toHaveLength(0);
    expect(state.transactions).toHaveLength(1);
    expect(state.transactions[0]).toMatchObject({
      direction: "IN",
      category: "OWNER_INVEST",
      amount: "10000.00",
    });
  });

  it("transfer 3000 Cash -> Bank with fee 0 -> Cash -3000, Bank +3000; optional fee creates Expense", async () => {
    const { state, mockPrisma } = createFinanceMockDb({
      cashBalance: "10000.00",
      bankBalance: "0.00",
    });

    const trf1 = await transferBetweenAccounts(
      {
        fromAccountId: "acc-cash",
        toAccountId: "acc-bank",
        amount: "3000",
        fee: "0",
        date: "2026-12-20",
      },
      "user-owner",
      mockPrisma,
    );

    expect(trf1.fromBalance).toBe("7000.00");
    expect(trf1.toBalance).toBe("3000.00");
    expect(trf1.expenseId).toBeNull();
    expect(state.accounts.get("acc-cash")?.balance).toBe("7000.00");
    expect(state.accounts.get("acc-bank")?.balance).toBe("3000.00");

    const trfTxns = state.transactions.filter((t) => t.refId === trf1.transferRef);
    expect(trfTxns).toHaveLength(2);

    // Transfer with fee 50
    const trf2 = await transferBetweenAccounts(
      {
        fromAccountId: "acc-bank",
        toAccountId: "acc-cash",
        amount: "1000",
        fee: "50",
        date: "2026-12-20",
        note: "ব্যাংক উত্তোলন চার্জসহ",
      },
      "user-owner",
      mockPrisma,
    );

    expect(trf2.expenseId).toBeTruthy();
    expect(state.expenseCategories.has(TRANSFER_FEE_CATEGORY_NAME)).toBe(true);
    expect(state.expenses).toHaveLength(1);
    expect(state.accounts.get("acc-bank")?.balance).toBe("1950.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("8000.00");
  });

  it("customer due 500: receive 300 -> balance 200; receiving 600 is rejected; CASHIER blocked from Bank", async () => {
    const { state, mockPrisma } = createFinanceMockDb({
      cashBalance: "1000.00",
      customerOpening: "0.00",
      customerBalance: "500.00",
      dueSales: [
        {
          id: "sale-1",
          invoiceNo: "INV-20261220-0001",
          total: "500.00",
          paid: "0.00",
          due: "500.00",
        },
      ],
    });

    // Receiving 600 (> 500 due) is rejected
    await expect(
      receiveCustomerPayment(
        {
          customerId: "cust-1",
          accountId: "acc-cash",
          amount: "600",
          date: "2026-12-20",
        },
        { id: "user-owner", name: "মালিক", role: "OWNER" },
        mockPrisma,
      ),
    ).rejects.toThrow("বর্তমান বাকি");

    // CASHIER cannot receive into Bank
    await expect(
      receiveCustomerPayment(
        {
          customerId: "cust-1",
          accountId: "acc-bank",
          amount: "300",
          date: "2026-12-20",
        },
        { id: "user-cashier", name: "ক্যাশিয়ার", role: "CASHIER" },
        mockPrisma,
      ),
    ).rejects.toThrow("শুধুমাত্র ক্যাশ");

    // Receive 300 into Cash (allowed for CASHIER too)
    const receipt = await receiveCustomerPayment(
      {
        customerId: "cust-1",
        accountId: "acc-cash",
        amount: "300",
        date: "2026-12-20",
      },
      { id: "user-cashier", name: "ক্যাশিয়ার", role: "CASHIER" },
      mockPrisma,
    );

    expect(receipt.remainingDue).toBe("200.00");
    expect(state.customers.get("cust-1")?.balance).toBe("200.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("1300.00");
    expect(state.sales[0].paid).toBe("300.00");
    expect(state.sales[0].due).toBe("200.00");
  });

  it("supplier balance 1800: pay 1800 from Cash -> balance 0, Cash -1800", async () => {
    const { state, mockPrisma } = createFinanceMockDb({
      cashBalance: "5000.00",
      supplierOpening: "0.00",
      supplierBalance: "1800.00",
      duePurchases: [
        {
          id: "pur-1",
          invoiceNo: "PUR-202612-0001",
          total: "1800.00",
          paid: "0.00",
          due: "1800.00",
        },
      ],
    });

    const receipt = await paySupplier(
      {
        supplierId: "sup-1",
        accountId: "acc-cash",
        amount: "1800",
        date: "2026-12-20",
      },
      { id: "user-owner", name: "মালিক" },
      mockPrisma,
    );

    expect(receipt.remainingDue).toBe("0.00");
    expect(state.suppliers.get("sup-1")?.balance).toBe("0.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("3200.00");
    expect(state.purchases[0].paid).toBe("1800.00");
    expect(state.purchases[0].due).toBe("0.00");
  });

  it("allocates FIFO across multiple due invoices and supports preferred invoice first", () => {
    const allocs = allocateFifoInvoices(
      "700",
      [
        { id: "inv-1", invoiceNo: "INV-1", due: "400" },
        { id: "inv-2", invoiceNo: "INV-2", due: "500" },
      ],
      "inv-2",
    );
    expect(allocs).toEqual([
      { invoiceId: "inv-2", invoiceNo: "INV-2", amount: "500.00" },
      { invoiceId: "inv-1", invoiceNo: "INV-1", amount: "200.00" },
    ]);
  });

  it("cancel payment restores balances & invoice due, and balance integrity check reports zero mismatch", async () => {
    const { state, mockPrisma } = createFinanceMockDb({
      cashBalance: "0.00",
      bankBalance: "0.00",
      customerOpening: "0.00",
      customerBalance: "500.00",
      supplierOpening: "0.00",
      supplierBalance: "1800.00",
      dueSales: [
        {
          id: "sale-1",
          invoiceNo: "INV-20261220-0001",
          total: "500.00",
          paid: "0.00",
          due: "500.00",
        },
      ],
      duePurchases: [
        {
          id: "pur-1",
          invoiceNo: "PUR-202612-0001",
          total: "1800.00",
          paid: "0.00",
          due: "1800.00",
        },
      ],
    });

    // 1. Owner invest 10000
    await recordOwnerCapital(
      {
        accountId: "acc-cash",
        type: "OWNER_INVEST",
        amount: "10000",
        date: "2026-12-20",
      },
      "user-owner",
      mockPrisma,
    );

    // 2. Transfer 3000 Cash -> Bank
    await transferBetweenAccounts(
      {
        fromAccountId: "acc-cash",
        toAccountId: "acc-bank",
        amount: "3000",
        fee: "0",
        date: "2026-12-20",
      },
      "user-owner",
      mockPrisma,
    );

    // 3. Receive 300 from customer
    const custPay = await receiveCustomerPayment(
      {
        customerId: "cust-1",
        accountId: "acc-cash",
        amount: "300",
        date: "2026-12-20",
      },
      { id: "user-owner", name: "মালিক", role: "OWNER" },
      mockPrisma,
    );

    // 4. Pay 1800 to supplier
    const supPay = await paySupplier(
      {
        supplierId: "sup-1",
        accountId: "acc-cash",
        amount: "1800",
        date: "2026-12-20",
      },
      { id: "user-owner", name: "মালিক" },
      mockPrisma,
    );

    // Integrity check before cancel -> 0 mismatches
    const checkBefore = await checkBalanceIntegrity(mockPrisma);
    expect(checkBefore.totalMismatches).toBe(0);

    // 5. Cancel customer payment -> restores Cash -300, customer +300, sale due 500
    await cancelPayment(
      { transactionId: custPay.id, reason: "ভুল এন্ট্রি" },
      "user-owner",
      mockPrisma,
    );

    expect(state.customers.get("cust-1")?.balance).toBe("500.00");
    expect(state.sales[0].paid).toBe("0.00");
    expect(state.sales[0].due).toBe("500.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("5200.00");

    // 6. Cancel supplier payment -> restores Cash +1800, supplier +1800, purchase due 1800
    await cancelPayment(
      { transactionId: supPay.id, reason: "চেক বাউন্স" },
      "user-owner",
      mockPrisma,
    );

    expect(state.suppliers.get("sup-1")?.balance).toBe("1800.00");
    expect(state.purchases[0].paid).toBe("0.00");
    expect(state.purchases[0].due).toBe("1800.00");
    expect(state.accounts.get("acc-cash")?.balance).toBe("7000.00");

    // Double cancel is rejected
    await expect(
      cancelPayment(
        { transactionId: supPay.id, reason: "দ্বিতীয়বার" },
        "user-owner",
        mockPrisma,
      ),
    ).rejects.toThrow("ইতিমধ্যে বাতিল");

    // Integrity check after cancels -> 0 mismatches across accounts, customers, suppliers
    const checkAfter = await checkBalanceIntegrity(mockPrisma);
    expect(checkAfter.totalMismatches).toBe(0);

    // Tamper check -> catches mismatch
    state.accounts.get("acc-cash")!.balance = "6900.00";
    const checkTampered = await checkBalanceIntegrity(mockPrisma);
    expect(checkTampered.totalMismatches).toBe(1);
    expect(checkTampered.accountMismatches[0]).toMatchObject({
      id: "acc-cash",
      cachedBalance: "6900.00",
      expectedBalance: "7000.00",
      diff: "-100.00",
    });
  });
});
