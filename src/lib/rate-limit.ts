import { db } from "@/lib/db";

const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10 minutes

export interface RateLimitDbClient {
  loginAttempt: {
    findMany: (args: {
      where: { phone: string; failedAt: { gt: Date } };
      orderBy: { failedAt: "asc" };
      select: { failedAt: true };
    }) => Promise<Array<{ failedAt: Date }>>;
    create: (args: {
      data: { phone: string; failedAt: Date };
    }) => Promise<unknown>;
    deleteMany: (args: {
      where: { phone: string } | { phone: string; failedAt: { lte: Date } };
    }) => Promise<unknown>;
  };
}

function normalizeKey(phone: string): string {
  return phone.trim();
}

/**
 * Serverless-safe login rate limiter backed by the `login_attempts` DB table.
 * Blocks login for a phone number after 5 failed attempts within 10 minutes.
 */
export async function isLoginRateLimited(
  phone: string,
  now = Date.now(),
  client: RateLimitDbClient = db,
): Promise<{ limited: boolean; remainingSeconds: number }> {
  const key = normalizeKey(phone);
  const cutoff = new Date(now - WINDOW_MS);

  const recent = await client.loginAttempt.findMany({
    where: { phone: key, failedAt: { gt: cutoff } },
    orderBy: { failedAt: "asc" },
    select: { failedAt: true },
  });

  if (recent.length >= MAX_FAILED_ATTEMPTS) {
    const oldest = recent[0]!.failedAt.getTime();
    const remainingMs = Math.max(0, oldest + WINDOW_MS - now);
    return {
      limited: true,
      remainingSeconds: Math.ceil(remainingMs / 1000),
    };
  }

  return { limited: false, remainingSeconds: 0 };
}

export async function recordFailedLogin(
  phone: string,
  now = Date.now(),
  client: RateLimitDbClient = db,
): Promise<void> {
  const key = normalizeKey(phone);
  const cutoff = new Date(now - WINDOW_MS);

  await client.loginAttempt.deleteMany({
    where: { phone: key, failedAt: { lte: cutoff } },
  });

  await client.loginAttempt.create({
    data: { phone: key, failedAt: new Date(now) },
  });
}

export async function clearLoginAttempts(
  phone: string,
  client: RateLimitDbClient = db,
): Promise<void> {
  await client.loginAttempt.deleteMany({
    where: { phone: normalizeKey(phone) },
  });
}
