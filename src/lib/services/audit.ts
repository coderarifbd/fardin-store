import type { Prisma, Role } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { dayRange } from "@/lib/dates";

type DbClient = Prisma.TransactionClient | typeof db;

export const AUDIT_PAGE_SIZE = 25;

export interface AuditLogEntry {
  userId: string;
  action: string;
  entity: string;
  entityId: string;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
}

export async function writeAuditLog(
  client: DbClient,
  entry: AuditLogEntry,
): Promise<void> {
  await client.auditLog.create({
    data: {
      userId: entry.userId,
      action: entry.action,
      entity: entry.entity,
      entityId: entry.entityId,
      before: entry.before,
      after: entry.after,
    },
  });
}

export interface AuditLogListItem {
  id: string;
  createdAt: string;
  userId: string;
  userName: string;
  userRole: Role;
  action: string;
  entity: string;
  entityId: string;
  before: unknown;
  after: unknown;
}

export interface AuditLogListResult {
  items: AuditLogListItem[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export async function listAuditLogs(
  filters: {
    userId?: string;
    action?: string;
    entity?: string;
    from?: string;
    to?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<AuditLogListResult> {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(100, Math.max(1, filters.pageSize ?? AUDIT_PAGE_SIZE));

  const where: Prisma.AuditLogWhereInput = {};
  if (filters.userId) where.userId = filters.userId;
  if (filters.action) where.action = filters.action;
  if (filters.entity) where.entity = filters.entity;

  const ymdRe = /^\d{4}-\d{2}-\d{2}$/;
  if (
    (filters.from && ymdRe.test(filters.from)) ||
    (filters.to && ymdRe.test(filters.to))
  ) {
    where.createdAt = {};
    if (filters.from && ymdRe.test(filters.from)) {
      where.createdAt.gte = dayRange(filters.from).start;
    }
    if (filters.to && ymdRe.test(filters.to)) {
      where.createdAt.lte = dayRange(filters.to).end;
    }
  }

  const [totalCount, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({
      where,
      include: {
        user: { select: { name: true, role: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return {
    items: rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      userId: r.userId,
      userName: r.user.name,
      userRole: r.user.role,
      action: r.action,
      entity: r.entity,
      entityId: r.entityId,
      before: r.before,
      after: r.after,
    })),
    totalCount,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
  };
}

export interface AuditFilterOptions {
  users: Array<{ id: string; name: string; role: Role }>;
  actions: string[];
  entities: string[];
}

export async function getAuditFilterOptions(): Promise<AuditFilterOptions> {
  const [users, actionRows, entityRows] = await Promise.all([
    db.user.findMany({
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
    db.auditLog.findMany({
      distinct: ["action"],
      select: { action: true },
      orderBy: { action: "asc" },
    }),
    db.auditLog.findMany({
      distinct: ["entity"],
      select: { entity: true },
      orderBy: { entity: "asc" },
    }),
  ]);

  return {
    users,
    actions: actionRows.map((a) => a.action),
    entities: entityRows.map((e) => e.entity),
  };
}
