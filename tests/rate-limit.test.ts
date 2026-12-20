import { describe, expect, it } from "vitest";
import { getNavItemsForRole } from "@/lib/navigation";
import {
  clearLoginAttempts,
  isLoginRateLimited,
  recordFailedLogin,
} from "@/lib/rate-limit";

describe("login rate limiter", () => {
  it("blocks after 5 failed attempts within 10 minutes and resets after window or clear", () => {
    const phone = "01700000001";
    const start = 1_700_000_000_000;
    clearLoginAttempts(phone);

    for (let i = 0; i < 4; i++) {
      recordFailedLogin(phone, start + i * 1000);
      expect(isLoginRateLimited(phone, start + i * 1000).limited).toBe(false);
    }

    // 5th failed attempt triggers rate limit
    recordFailedLogin(phone, start + 4000);
    const blocked = isLoginRateLimited(phone, start + 5000);
    expect(blocked.limited).toBe(true);
    expect(blocked.remainingSeconds).toBeGreaterThan(0);

    // Other phones remain unaffected
    expect(isLoginRateLimited("01700000002", start + 5000).limited).toBe(false);

    // After 10 minutes + 1ms, attempts expire
    const afterWindow = start + 10 * 60 * 1000 + 5000;
    expect(isLoginRateLimited(phone, afterWindow).limited).toBe(false);

    // Clear resets immediately
    for (let i = 0; i < 5; i++) {
      recordFailedLogin(phone, start + i * 100);
    }
    expect(isLoginRateLimited(phone, start + 1000).limited).toBe(true);
    clearLoginAttempts(phone);
    expect(isLoginRateLimited(phone, start + 1000).limited).toBe(false);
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
