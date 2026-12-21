import Decimal from "decimal.js";
import type { Prisma, Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { DateRange } from "@/lib/dates";
import { isZero, round2, toDec } from "@/lib/money";
import { digitVariants, tokenizeQuery } from "@/lib/search-utils";
import { writeAuditLog } from "@/lib/services/audit";
import {
  getCustomerLedger,
  getSupplierLedger,
  type PartyLedgerResult,
} from "@/lib/services/ledger";
import type {
  CreatePartyInput,
  QuickCustomerInput,
  UpdatePartyInput,
} from "@/lib/validations/party";

export const PARTIES_PAGE_SIZE = 25;

export interface PartyListItem {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: string;
  balance: string;
  isActive: boolean;
  isWalkIn?: boolean;
}

export interface ListPartiesParams {
  search?: string;
  dueOnly?: boolean;
  showInactive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface ListPartiesResult {
  items: PartyListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  totalBalance: string;
}

export interface PartyDetailData {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  openingBalance: string;
  balance: string;
  isActive: boolean;
  isWalkIn: boolean;
  totalInvoiceAmount: string;
  totalPaidAmount: string;
  ledger: PartyLedgerResult;
}

// ---------------------------------------------------------------------------
// Suppliers
// ---------------------------------------------------------------------------

export async function listSuppliers(
  params: ListPartiesParams,
): Promise<ListPartiesResult> {
  const pageSize = params.pageSize ?? PARTIES_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);

  const andConditions: Prisma.SupplierWhereInput[] = [];

  const search = params.search?.trim();
  if (search) {
    const tokens = tokenizeQuery(search);
    for (const tok of tokens) {
      const variants = digitVariants(tok);
      andConditions.push({
        OR: variants.flatMap((v) => [
          { name: { contains: v, mode: "insensitive" } },
          { phone: { contains: v, mode: "insensitive" } },
          { address: { contains: v, mode: "insensitive" } },
        ]),
      });
    }
  }

  if (params.dueOnly) {
    andConditions.push({ balance: { gt: 0 } });
  }

  if (!params.showInactive) {
    andConditions.push({ isActive: true });
  }

  const where: Prisma.SupplierWhereInput =
    andConditions.length > 0 ? { AND: andConditions } : {};

  const [total, aggregate, rows] = await Promise.all([
    db.supplier.count({ where }),
    db.supplier.aggregate({ where, _sum: { balance: true } }),
    db.supplier.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone,
      address: s.address,
      openingBalance: s.openingBalance.toFixed(2),
      balance: s.balance.toFixed(2),
      isActive: s.isActive,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    totalBalance: round2(aggregate._sum.balance ?? 0).toFixed(2),
  };
}

export async function getSupplierDetail(
  id: string,
  range: DateRange,
): Promise<PartyDetailData | null> {
  const supplier = await db.supplier.findUnique({ where: { id } });
  if (!supplier) return null;

  const [purchaseAgg, paidAgg, ledger] = await Promise.all([
    db.purchase.aggregate({
      where: { supplierId: id, status: "POSTED" },
      _sum: { total: true },
    }),
    db.transaction.aggregate({
      where: {
        partyType: "SUPPLIER",
        partyId: id,
        direction: "OUT",
        status: "POSTED",
      },
      _sum: { amount: true },
    }),
    getSupplierLedger(id, range),
  ]);

  return {
    id: supplier.id,
    name: supplier.name,
    phone: supplier.phone,
    address: supplier.address,
    openingBalance: supplier.openingBalance.toFixed(2),
    balance: supplier.balance.toFixed(2),
    isActive: supplier.isActive,
    isWalkIn: false,
    totalInvoiceAmount: round2(purchaseAgg._sum.total ?? 0).toFixed(2),
    totalPaidAmount: round2(paidAgg._sum.amount ?? 0).toFixed(2),
    ledger,
  };
}

export async function createSupplier(
  input: CreatePartyInput,
  actorId: string,
): Promise<PartyListItem> {
  const phone = input.phone?.trim() || null;
  const address = input.address?.trim() || null;
  const opening =
    input.openingBalance && input.openingBalance.trim() !== ""
      ? round2(input.openingBalance.trim())
      : new Decimal(0);

  const created = await db.$transaction(async (tx) => {
    const supplier = await tx.supplier.create({
      data: {
        name: input.name.trim(),
        phone,
        address,
        openingBalance: opening.toFixed(2),
        balance: opening.toFixed(2),
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "SUPPLIER_CREATE",
      entity: "Supplier",
      entityId: supplier.id,
      after: {
        name: supplier.name,
        phone: supplier.phone,
        address: supplier.address,
        openingBalance: opening.toFixed(2),
      },
    });

    return supplier;
  });

  return {
    id: created.id,
    name: created.name,
    phone: created.phone,
    address: created.address,
    openingBalance: created.openingBalance.toFixed(2),
    balance: created.balance.toFixed(2),
    isActive: created.isActive,
  };
}

export async function updateSupplier(
  input: UpdatePartyInput,
  actorId: string,
): Promise<void> {
  const existing = await db.supplier.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new Error("সাপ্লায়ার পাওয়া যায়নি");
  }

  const phone = input.phone?.trim() || null;
  const address = input.address?.trim() || null;

  await db.$transaction(async (tx) => {
    const updated = await tx.supplier.update({
      where: { id: input.id },
      data: {
        name: input.name.trim(),
        phone,
        address,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "SUPPLIER_UPDATE",
      entity: "Supplier",
      entityId: updated.id,
      before: {
        name: existing.name,
        phone: existing.phone,
        address: existing.address,
      },
      after: {
        name: updated.name,
        phone: updated.phone,
        address: updated.address,
      },
    });
  });
}

export async function toggleSupplierActive(
  id: string,
  isActive: boolean,
  actorId: string,
): Promise<void> {
  const existing = await db.supplier.findUnique({ where: { id } });
  if (!existing) {
    throw new Error("সাপ্লায়ার পাওয়া যায়নি");
  }

  if (!isActive && !isZero(existing.balance)) {
    throw new Error(
      "বাকি/ব্যালেন্স শূন্য না হলে সাপ্লায়ার নিষ্ক্রিয় করা যাবে না",
    );
  }

  await db.$transaction(async (tx) => {
    await tx.supplier.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive ? "SUPPLIER_ACTIVATE" : "SUPPLIER_DEACTIVATE",
      entity: "Supplier",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}

// ---------------------------------------------------------------------------
// Customers
// ---------------------------------------------------------------------------

export async function listCustomers(
  params: ListPartiesParams,
): Promise<ListPartiesResult> {
  const pageSize = params.pageSize ?? PARTIES_PAGE_SIZE;
  const page = Math.max(1, params.page ?? 1);

  // Hide walk-in customer "সাধারণ ক্রেতা" from list by default
  const andConditions: Prisma.CustomerWhereInput[] = [{ isWalkIn: false }];

  const search = params.search?.trim();
  if (search) {
    const tokens = tokenizeQuery(search);
    for (const tok of tokens) {
      const variants = digitVariants(tok);
      andConditions.push({
        OR: variants.flatMap((v) => [
          { name: { contains: v, mode: "insensitive" } },
          { phone: { contains: v, mode: "insensitive" } },
          { address: { contains: v, mode: "insensitive" } },
        ]),
      });
    }
  }

  if (params.dueOnly) {
    andConditions.push({ balance: { gt: 0 } });
  }

  if (!params.showInactive) {
    andConditions.push({ isActive: true });
  }

  const where: Prisma.CustomerWhereInput = { AND: andConditions };

  const [total, aggregate, rows] = await Promise.all([
    db.customer.count({ where }),
    db.customer.aggregate({ where, _sum: { balance: true } }),
    db.customer.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      address: c.address,
      openingBalance: c.openingBalance.toFixed(2),
      balance: c.balance.toFixed(2),
      isActive: c.isActive,
      isWalkIn: c.isWalkIn,
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    totalBalance: round2(aggregate._sum.balance ?? 0).toFixed(2),
  };
}

export async function getCustomerDetail(
  id: string,
  range: DateRange,
): Promise<PartyDetailData | null> {
  const customer = await db.customer.findUnique({ where: { id } });
  if (!customer) return null;

  const [saleAgg, paidAgg, ledger] = await Promise.all([
    db.sale.aggregate({
      where: { customerId: id, status: "POSTED" },
      _sum: { total: true },
    }),
    db.transaction.aggregate({
      where: {
        partyType: "CUSTOMER",
        partyId: id,
        direction: "IN",
        status: "POSTED",
      },
      _sum: { amount: true },
    }),
    getCustomerLedger(id, range),
  ]);

  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    address: customer.address,
    openingBalance: customer.openingBalance.toFixed(2),
    balance: customer.balance.toFixed(2),
    isActive: customer.isActive,
    isWalkIn: customer.isWalkIn,
    totalInvoiceAmount: round2(saleAgg._sum.total ?? 0).toFixed(2),
    totalPaidAmount: round2(paidAgg._sum.amount ?? 0).toFixed(2),
    ledger,
  };
}

export async function createCustomer(
  input: CreatePartyInput,
  actorId: string,
  actorRole: Role,
): Promise<PartyListItem> {
  const phone = input.phone?.trim() || null;
  const address = input.address?.trim() || null;

  // CASHIER cannot set opening balance
  const canSetOpening = actorRole === "OWNER" || actorRole === "MANAGER";
  const opening =
    canSetOpening && input.openingBalance && input.openingBalance.trim() !== ""
      ? round2(input.openingBalance.trim())
      : new Decimal(0);

  if (phone) {
    const duplicate = await db.customer.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error("এই ফোন নম্বর দিয়ে আগেই একটি কাস্টমার তৈরি করা আছে");
    }
  }

  const created = await db.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        name: input.name.trim(),
        phone,
        address,
        openingBalance: opening.toFixed(2),
        balance: opening.toFixed(2),
        isWalkIn: false,
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "CUSTOMER_CREATE",
      entity: "Customer",
      entityId: customer.id,
      after: {
        name: customer.name,
        phone: customer.phone,
        address: customer.address,
        openingBalance: opening.toFixed(2),
      },
    });

    return customer;
  });

  return {
    id: created.id,
    name: created.name,
    phone: created.phone,
    address: created.address,
    openingBalance: created.openingBalance.toFixed(2),
    balance: created.balance.toFixed(2),
    isActive: created.isActive,
    isWalkIn: created.isWalkIn,
  };
}

export async function quickCreateCustomer(
  input: QuickCustomerInput,
  actorId: string,
): Promise<{ id: string; name: string; phone: string }> {
  const phone = input.phone.trim();
  const duplicate = await db.customer.findUnique({
    where: { phone },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("এই ফোন নম্বর দিয়ে আগেই একটি কাস্টমার আছে");
  }

  const created = await db.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        name: input.name.trim(),
        phone,
        openingBalance: "0.00",
        balance: "0.00",
        isWalkIn: false,
        isActive: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "CUSTOMER_CREATE",
      entity: "Customer",
      entityId: customer.id,
      after: { name: customer.name, phone: customer.phone },
    });

    return customer;
  });

  return {
    id: created.id,
    name: created.name,
    phone: created.phone ?? phone,
  };
}

export async function updateCustomer(
  input: UpdatePartyInput,
  actorId: string,
): Promise<void> {
  const existing = await db.customer.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new Error("কাস্টমার পাওয়া যায়নি");
  }
  if (existing.isWalkIn) {
    throw new Error("সাধারণ ক্রেতা (Walk-in) সম্পাদনা করা যাবে না");
  }

  const phone = input.phone?.trim() || null;
  const address = input.address?.trim() || null;

  if (phone && phone !== existing.phone) {
    const duplicate = await db.customer.findUnique({
      where: { phone },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error("এই ফোন নম্বরটি অন্য কাস্টমারের জন্য ব্যবহৃত হচ্ছে");
    }
  }

  await db.$transaction(async (tx) => {
    const updated = await tx.customer.update({
      where: { id: input.id },
      data: {
        name: input.name.trim(),
        phone,
        address,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "CUSTOMER_UPDATE",
      entity: "Customer",
      entityId: updated.id,
      before: {
        name: existing.name,
        phone: existing.phone,
        address: existing.address,
      },
      after: {
        name: updated.name,
        phone: updated.phone,
        address: updated.address,
      },
    });
  });
}

export async function searchActiveCustomers(query = "") {
  const q = query.trim();
  return db.customer.findMany({
    where: {
      isActive: true,
      ...(q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
            ],
          }
        : {}),
    },
    select: {
      id: true,
      name: true,
      phone: true,
      isWalkIn: true,
      balance: true,
    },
    orderBy: [{ isWalkIn: "desc" }, { name: "asc" }],
    take: 25,
  });
}

export async function toggleCustomerActive(
  id: string,
  isActive: boolean,
  actorId: string,
): Promise<void> {
  const existing = await db.customer.findUnique({ where: { id } });
  if (!existing) {
    throw new Error("কাস্টমার পাওয়া যায়নি");
  }
  if (existing.isWalkIn) {
    throw new Error("সাধারণ ক্রেতা (Walk-in) নিষ্ক্রিয় করা যাবে না");
  }

  if (!isActive && !toDec(existing.balance).isZero()) {
    throw new Error(
      "বাকি/ব্যালেন্স শূন্য না হলে কাস্টমার নিষ্ক্রিয় করা যাবে না",
    );
  }

  await db.$transaction(async (tx) => {
    await tx.customer.update({
      where: { id },
      data: { isActive },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: isActive ? "CUSTOMER_ACTIVATE" : "CUSTOMER_DEACTIVATE",
      entity: "Customer",
      entityId: id,
      before: { isActive: existing.isActive },
      after: { isActive },
    });
  });
}
