import type { UnitDimension } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  BrandInput,
  CategoryInput,
  UnitInput,
  UpdateBrandInput,
  UpdateCategoryInput,
  UpdateUnitInput,
} from "@/lib/validations/catalog";

export interface UnitListItem {
  id: string;
  name: string;
  nameBn: string;
  symbol: string;
  dimension: UnitDimension;
  toStandard: string;
  isStandard: boolean;
  allowFraction: boolean;
  usageCount: number;
}

export interface CategoryListItem {
  id: string;
  name: string;
  parentId: string | null;
  parentName: string | null;
  productCount: number;
  childCount: number;
}

export interface BrandListItem {
  id: string;
  name: string;
  productCount: number;
}

// ---------------------------------------------------------------------------
// Units
// ---------------------------------------------------------------------------

export async function listUnits(): Promise<UnitListItem[]> {
  const units = await db.unit.findMany({
    include: {
      _count: {
        select: {
          baseProducts: true,
          productUnits: true,
          purchaseItems: true,
          saleItems: true,
        },
      },
    },
    orderBy: [{ dimension: "asc" }, { isStandard: "desc" }, { name: "asc" }],
  });

  return units.map((u) => ({
    id: u.id,
    name: u.name,
    nameBn: u.nameBn,
    symbol: u.symbol,
    dimension: u.dimension,
    toStandard: u.toStandard.toString(),
    isStandard: u.isStandard,
    allowFraction: u.allowFraction,
    usageCount:
      u._count.baseProducts +
      u._count.productUnits +
      u._count.purchaseItems +
      u._count.saleItems,
  }));
}

export async function createUnit(
  input: UnitInput,
  actorId: string,
): Promise<UnitListItem> {
  const duplicate = await db.unit.findFirst({
    where: {
      name: { equals: input.name, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("এই নামে আগেই একটি ইউনিট আছে");
  }

  const created = await db.$transaction(async (tx) => {
    const unit = await tx.unit.create({
      data: {
        name: input.name,
        nameBn: input.nameBn,
        symbol: input.symbol,
        dimension: input.dimension,
        toStandard: input.toStandard,
        isStandard: input.isStandard,
        allowFraction: input.allowFraction,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "UNIT_CREATE",
      entity: "Unit",
      entityId: unit.id,
      after: {
        name: unit.name,
        nameBn: unit.nameBn,
        symbol: unit.symbol,
        dimension: unit.dimension,
        toStandard: unit.toStandard.toString(),
        isStandard: unit.isStandard,
        allowFraction: unit.allowFraction,
      },
    });

    return unit;
  });

  return {
    id: created.id,
    name: created.name,
    nameBn: created.nameBn,
    symbol: created.symbol,
    dimension: created.dimension,
    toStandard: created.toStandard.toString(),
    isStandard: created.isStandard,
    allowFraction: created.allowFraction,
    usageCount: 0,
  };
}

export async function updateUnit(
  input: UpdateUnitInput,
  actorId: string,
): Promise<void> {
  const existing = await db.unit.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new Error("ইউনিট পাওয়া যায়নি");
  }

  const duplicate = await db.unit.findFirst({
    where: {
      id: { not: input.id },
      name: { equals: input.name, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("এই নামে অন্য একটি ইউনিট আগে থেকেই আছে");
  }

  await db.$transaction(async (tx) => {
    const updated = await tx.unit.update({
      where: { id: input.id },
      data: {
        name: input.name,
        nameBn: input.nameBn,
        symbol: input.symbol,
        dimension: input.dimension,
        toStandard: input.toStandard,
        isStandard: input.isStandard,
        allowFraction: input.allowFraction,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "UNIT_UPDATE",
      entity: "Unit",
      entityId: updated.id,
      before: {
        name: existing.name,
        nameBn: existing.nameBn,
        symbol: existing.symbol,
        dimension: existing.dimension,
        toStandard: existing.toStandard.toString(),
        isStandard: existing.isStandard,
        allowFraction: existing.allowFraction,
      },
      after: {
        name: updated.name,
        nameBn: updated.nameBn,
        symbol: updated.symbol,
        dimension: updated.dimension,
        toStandard: updated.toStandard.toString(),
        isStandard: updated.isStandard,
        allowFraction: updated.allowFraction,
      },
    });
  });
}

export async function deleteUnit(id: string, actorId: string): Promise<void> {
  const existing = await db.unit.findUnique({
    where: { id },
    include: {
      _count: {
        select: {
          baseProducts: true,
          productUnits: true,
          purchaseItems: true,
          saleItems: true,
        },
      },
    },
  });

  if (!existing) {
    throw new Error("ইউনিট পাওয়া যায়নি");
  }

  const usage =
    existing._count.baseProducts +
    existing._count.productUnits +
    existing._count.purchaseItems +
    existing._count.saleItems;

  if (usage > 0) {
    throw new Error(
      "এই ইউনিটটি প্রোডাক্টে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
    );
  }

  await db.$transaction(async (tx) => {
    await tx.unit.delete({ where: { id } });
    await writeAuditLog(tx, {
      userId: actorId,
      action: "UNIT_DELETE",
      entity: "Unit",
      entityId: id,
      before: {
        name: existing.name,
        nameBn: existing.nameBn,
        symbol: existing.symbol,
      },
    });
  });
}

// ---------------------------------------------------------------------------
// Categories (max 1 parent level)
// ---------------------------------------------------------------------------

export async function listCategories(): Promise<CategoryListItem[]> {
  const categories = await db.category.findMany({
    include: {
      parent: { select: { name: true } },
      _count: { select: { products: true, children: true } },
    },
    orderBy: [{ parentId: "asc" }, { name: "asc" }],
  });

  const roots = categories.filter((c) => !c.parentId);
  const childrenByParent = new Map<string, typeof categories>();
  for (const c of categories) {
    if (c.parentId) {
      const list = childrenByParent.get(c.parentId) ?? [];
      list.push(c);
      childrenByParent.set(c.parentId, list);
    }
  }

  const ordered: CategoryListItem[] = [];
  for (const root of roots) {
    ordered.push({
      id: root.id,
      name: root.name,
      parentId: null,
      parentName: null,
      productCount: root._count.products,
      childCount: root._count.children,
    });
    const children = childrenByParent.get(root.id) ?? [];
    for (const child of children) {
      ordered.push({
        id: child.id,
        name: child.name,
        parentId: child.parentId,
        parentName: child.parent?.name ?? root.name,
        productCount: child._count.products,
        childCount: child._count.children,
      });
    }
  }

  return ordered;
}

export async function createCategory(
  input: CategoryInput,
  actorId: string,
): Promise<void> {
  const parentId = input.parentId?.trim() || null;

  if (parentId) {
    const parent = await db.category.findUnique({
      where: { id: parentId },
      select: { id: true, parentId: true },
    });
    if (!parent) {
      throw new Error("মূল ক্যাটাগরি পাওয়া যায়নি");
    }
    if (parent.parentId) {
      throw new Error("সর্বোচ্চ এক ধাপ সাব-ক্যাটাগরি তৈরি করা যাবে");
    }
  }

  await db.$transaction(async (tx) => {
    const category = await tx.category.create({
      data: {
        name: input.name,
        parentId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "CATEGORY_CREATE",
      entity: "Category",
      entityId: category.id,
      after: { name: category.name, parentId: category.parentId },
    });
  });
}

export async function updateCategory(
  input: UpdateCategoryInput,
  actorId: string,
): Promise<void> {
  const existing = await db.category.findUnique({
    where: { id: input.id },
    include: { _count: { select: { children: true } } },
  });
  if (!existing) {
    throw new Error("ক্যাটাগরি পাওয়া যায়নি");
  }

  const parentId = input.parentId?.trim() || null;

  if (parentId === input.id) {
    throw new Error("নিজেকে মূল ক্যাটাগরি হিসেবে নির্বাচন করা যাবে না");
  }

  if (parentId) {
    if (existing._count.children > 0) {
      throw new Error(
        "এই ক্যাটাগরির অধীনে সাব-ক্যাটাগরি থাকায় এটিকে সাব-ক্যাটাগরি করা যাবে না",
      );
    }
    const parent = await db.category.findUnique({
      where: { id: parentId },
      select: { id: true, parentId: true },
    });
    if (!parent) {
      throw new Error("মূল ক্যাটাগরি পাওয়া যায়নি");
    }
    if (parent.parentId) {
      throw new Error("সর্বোচ্চ এক ধাপ সাব-ক্যাটাগরি তৈরি করা যাবে");
    }
  }

  await db.$transaction(async (tx) => {
    const updated = await tx.category.update({
      where: { id: input.id },
      data: {
        name: input.name,
        parentId,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "CATEGORY_UPDATE",
      entity: "Category",
      entityId: updated.id,
      before: { name: existing.name, parentId: existing.parentId },
      after: { name: updated.name, parentId: updated.parentId },
    });
  });
}

export async function deleteCategory(
  id: string,
  actorId: string,
): Promise<void> {
  const existing = await db.category.findUnique({
    where: { id },
    include: { _count: { select: { products: true, children: true } } },
  });
  if (!existing) {
    throw new Error("ক্যাটাগরি পাওয়া যায়নি");
  }
  if (existing._count.products > 0 || existing._count.children > 0) {
    throw new Error(
      "এই ক্যাটাগরিটি প্রোডাক্ট বা সাব-ক্যাটাগরিতে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
    );
  }

  await db.$transaction(async (tx) => {
    await tx.category.delete({ where: { id } });
    await writeAuditLog(tx, {
      userId: actorId,
      action: "CATEGORY_DELETE",
      entity: "Category",
      entityId: id,
      before: { name: existing.name, parentId: existing.parentId },
    });
  });
}

// ---------------------------------------------------------------------------
// Brands
// ---------------------------------------------------------------------------

export async function listBrands(): Promise<BrandListItem[]> {
  const brands = await db.brand.findMany({
    include: { _count: { select: { products: true } } },
    orderBy: { name: "asc" },
  });

  return brands.map((b) => ({
    id: b.id,
    name: b.name,
    productCount: b._count.products,
  }));
}

export async function createBrand(
  input: BrandInput,
  actorId: string,
): Promise<void> {
  const duplicate = await db.brand.findFirst({
    where: { name: { equals: input.name, mode: "insensitive" } },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("এই নামে আগেই একটি ব্র্যান্ড আছে");
  }

  await db.$transaction(async (tx) => {
    const brand = await tx.brand.create({
      data: { name: input.name },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "BRAND_CREATE",
      entity: "Brand",
      entityId: brand.id,
      after: { name: brand.name },
    });
  });
}

export async function updateBrand(
  input: UpdateBrandInput,
  actorId: string,
): Promise<void> {
  const existing = await db.brand.findUnique({ where: { id: input.id } });
  if (!existing) {
    throw new Error("ব্র্যান্ড পাওয়া যায়নি");
  }

  const duplicate = await db.brand.findFirst({
    where: {
      id: { not: input.id },
      name: { equals: input.name, mode: "insensitive" },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw new Error("এই নামে অন্য একটি ব্র্যান্ড আগে থেকেই আছে");
  }

  await db.$transaction(async (tx) => {
    const updated = await tx.brand.update({
      where: { id: input.id },
      data: { name: input.name },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "BRAND_UPDATE",
      entity: "Brand",
      entityId: updated.id,
      before: { name: existing.name },
      after: { name: updated.name },
    });
  });
}

export async function deleteBrand(id: string, actorId: string): Promise<void> {
  const existing = await db.brand.findUnique({
    where: { id },
    include: { _count: { select: { products: true } } },
  });
  if (!existing) {
    throw new Error("ব্র্যান্ড পাওয়া যায়নি");
  }
  if (existing._count.products > 0) {
    throw new Error(
      "এই ব্র্যান্ডটি প্রোডাক্টে ব্যবহৃত হচ্ছে, তাই মুছে ফেলা যাবে না",
    );
  }

  await db.$transaction(async (tx) => {
    await tx.brand.delete({ where: { id } });
    await writeAuditLog(tx, {
      userId: actorId,
      action: "BRAND_DELETE",
      entity: "Brand",
      entityId: id,
      before: { name: existing.name },
    });
  });
}
