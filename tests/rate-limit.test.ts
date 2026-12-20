import { describe, expect, it } from "vitest";
import { getNavItemsForRole } from "@/lib/navigation";
import {
  clearLoginAttempts,
  isLoginRateLimited,
  recordFailedLogin,
  type RateLimitDbClient,
} from "@/lib/rate-limit";

function createMockRateLimitDb(): RateLimitDbClient {
  const rows: Array<{ phone: string; failedAt: Date }> = [];

  return {
    loginAttempt: {
      findMany: async ({ where }) =>
        rows
          .filter(
            (r) =>
              r.phone === where.phone &&
              r.failedAt.getTime() > where.failedAt.gt.getTime(),
          )
          .sort((a, b) => a.failedAt.getTime() - b.failedAt.getTime())
          .map((r) => ({ failedAt: r.failedAt })),
      create: async ({ data }) => {
        rows.push({ phone: data.phone, failedAt: data.failedAt });
      },
      deleteMany: async ({ where }) => {
        for (let i = rows.length - 1; i >= 0; i--) {
          const row = rows[i]!;
          if (row.phone !== where.phone) continue;
          if ("failedAt" in where) {
            if (row.failedAt.getTime() <= where.failedAt.lte.getTime()) {
              rows.splice(i, 1);
            }
          } else {
            rows.splice(i, 1);
          }
        }
      },
    },
  };
}

describe("login rate limiter (DB-backed serverless)", () => {
  it("blocks after 5 failed attempts within 10 minutes and resets after window or clear", async () => {
    const mockDb = createMockRateLimitDb();
    const phone = "01700000001";
    const start = 1_700_000_000_000;
    await clearLoginAttempts(phone, mockDb);

    for (let i = 0; i < 4; i++) {
      await recordFailedLogin(phone, start + i * 1000, mockDb);
      const status = await isLoginRateLimited(phone, start + i * 1000, mockDb);
      expect(status.limited).toBe(false);
    }

    // 5th failed attempt triggers rate limit
    await recordFailedLogin(phone, start + 4000, mockDb);
    const blocked = await isLoginRateLimited(phone, start + 5000, mockDb);
    expect(blocked.limited).toBe(true);
    expect(blocked.remainingSeconds).toBeGreaterThan(0);

    // Other phones remain unaffected
    const other = await isLoginRateLimited("01700000002", start + 5000, mockDb);
    expect(other.limited).toBe(false);

    // After 10 minutes + 1ms, attempts expire
    const afterWindow = start + 10 * 60 * 1000 + 5000;
    const expired = await isLoginRateLimited(phone, afterWindow, mockDb);
    expect(expired.limited).toBe(false);

    // Clear resets immediately
    for (let i = 0; i < 5; i++) {
      await recordFailedLogin(phone, start + i * 100, mockDb);
    }
    expect((await isLoginRateLimited(phone, start + 1000, mockDb)).limited).toBe(
      true,
    );
    await clearLoginAttempts(phone, mockDb);
    expect((await isLoginRateLimited(phone, start + 1000, mockDb)).limited).toBe(
      false,
    );
  });
});

describe("role navigation visibility", () => {
  it("shows only allowed items per role", () => {
    const cashierHrefs = getNavItemsForRole("CASHIER").map((i) => i.href);
    expect(cashierHrefs).toEqual([
      "/",
      "/pos",
      "/sales",
      "/products",
      "/customers",
      "/expenses",
    ]);

    const managerHrefs = getNavItemsForRole("MANAGER").map((i) => i.href);
    expect(managerHrefs).toContain("/dues");
    expect(managerHrefs).not.toContain("/settings");
    expect(managerHrefs).not.toContain("/users");
    expect(managerHrefs).toHaveLength(13);

    const ownerHrefs = getNavItemsForRole("OWNER").map((i) => i.href);
    expect(ownerHrefs).toContain("/dues");
    expect(ownerHrefs).toContain("/settings");
    expect(ownerHrefs).toContain("/users");
    expect(ownerHrefs).toHaveLength(15);
  });
});
