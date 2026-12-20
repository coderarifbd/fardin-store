import bcrypt from "bcryptjs";
import type { Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { writeAuditLog } from "@/lib/services/audit";
import type {
  CreateUserInput,
  ResetPasswordInput,
  UpdateUserInput,
} from "@/lib/validations/user";

export interface UserListItem {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  role: Role;
  isActive: boolean;
  createdAt: string;
}

export async function listUsers(): Promise<UserListItem[]> {
  const users = await db.user.findMany({
    select: {
      id: true,
      name: true,
      phone: true,
      email: true,
      role: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: [{ createdAt: "desc" }],
  });

  return users.map((u) => ({
    ...u,
    createdAt: u.createdAt.toISOString(),
  }));
}

export async function createUser(
  input: CreateUserInput,
  actorId: string,
): Promise<UserListItem> {
  const existing = await db.user.findUnique({
    where: { phone: input.phone },
    select: { id: true },
  });

  if (existing) {
    throw new Error("এই ফোন নম্বর দিয়ে আগেই একটি ইউজার তৈরি করা আছে");
  }

  const passwordHash = await bcrypt.hash(input.password, 12);

  const created = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: input.name,
        phone: input.phone,
        passwordHash,
        role: input.role,
        isActive: input.isActive,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "USER_CREATE",
      entity: "User",
      entityId: user.id,
      after: {
        name: user.name,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive,
      },
    });

    return user;
  });

  return {
    ...created,
    createdAt: created.createdAt.toISOString(),
  };
}

export async function updateUser(
  input: UpdateUserInput,
  actorId: string,
): Promise<UserListItem> {
  const existing = await db.user.findUnique({
    where: { id: input.id },
    select: {
      id: true,
      name: true,
      phone: true,
      role: true,
      isActive: true,
    },
  });

  if (!existing) {
    throw new Error("ইউজার পাওয়া যায়নি");
  }

  if (input.id === actorId) {
    if (!input.isActive) {
      throw new Error("নিজের অ্যাকাউন্ট নিষ্ক্রিয় করা যাবে না");
    }
    if (input.role !== "OWNER") {
      throw new Error("নিজের মালিক (OWNER) রোল পরিবর্তন করা যাবে না");
    }
  }

  if (input.phone !== existing.phone) {
    const duplicate = await db.user.findUnique({
      where: { phone: input.phone },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error("এই ফোন নম্বরটি অন্য ইউজারের জন্য ব্যবহৃত হচ্ছে");
    }
  }

  const updated = await db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: input.id },
      data: {
        name: input.name,
        phone: input.phone,
        role: input.role,
        isActive: input.isActive,
      },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        role: true,
        isActive: true,
        createdAt: true,
      },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "USER_UPDATE",
      entity: "User",
      entityId: user.id,
      before: {
        name: existing.name,
        phone: existing.phone,
        role: existing.role,
        isActive: existing.isActive,
      },
      after: {
        name: user.name,
        phone: user.phone,
        role: user.role,
        isActive: user.isActive,
      },
    });

    return user;
  });

  return {
    ...updated,
    createdAt: updated.createdAt.toISOString(),
  };
}

export async function resetUserPassword(
  input: ResetPasswordInput,
  actorId: string,
): Promise<void> {
  const existing = await db.user.findUnique({
    where: { id: input.id },
    select: { id: true, name: true, phone: true },
  });

  if (!existing) {
    throw new Error("ইউজার পাওয়া যায়নি");
  }

  const passwordHash = await bcrypt.hash(input.newPassword, 12);

  await db.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: input.id },
      data: { passwordHash },
    });

    await writeAuditLog(tx, {
      userId: actorId,
      action: "USER_PASSWORD_RESET",
      entity: "User",
      entityId: existing.id,
      after: {
        phone: existing.phone,
        passwordReset: true,
      },
    });
  });
}
