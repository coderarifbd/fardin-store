import { describe, expect, it } from "vitest";
import { dayRange, fiscalYearRange, formatDateBn, monthRange } from "@/lib/dates";
import { validateServerEnv } from "@/lib/env";

describe("Phase 14 — Timezone safety under TZ=UTC (Vercel servers)", () => {
  it("computes Asia/Dhaka day/month/year boundaries accurately even when process.env.TZ is UTC", () => {
    const prevTz = process.env.TZ;
    process.env.TZ = "UTC";

    try {
      // 2026-06-15 23:30 Asia/Dhaka === 2026-06-15 17:30:00Z
      const lateNightDhaka = new Date("2026-06-15T17:30:00.000Z");
      const r1 = dayRange(lateNightDhaka);
      expect(r1.start.toISOString()).toBe("2026-06-14T18:00:00.000Z");
      expect(r1.end.toISOString()).toBe("2026-06-15T17:59:59.999Z");
      expect(lateNightDhaka.getTime()).toBeGreaterThanOrEqual(r1.start.getTime());
      expect(lateNightDhaka.getTime()).toBeLessThanOrEqual(r1.end.getTime());

      // 2026-06-16 01:15 Asia/Dhaka === 2026-06-15 19:15:00Z (still June 15 in UTC, but June 16 in Dhaka!)
      const earlyMorningDhaka = new Date("2026-06-15T19:15:00.000Z");
      const r2 = dayRange(earlyMorningDhaka);
      expect(r2.start.toISOString()).toBe("2026-06-15T18:00:00.000Z");
      expect(r2.end.toISOString()).toBe("2026-06-16T17:59:59.999Z");
      expect(formatDateBn(earlyMorningDhaka)).toBe("১৬ জুন ২০২৬");

      // Month & fiscal year ranges stay Dhaka-aligned under UTC
      const june = monthRange(2026, 6);
      expect(june.start.toISOString()).toBe("2026-05-31T18:00:00.000Z");
      expect(june.end.toISOString()).toBe("2026-06-30T17:59:59.999Z");

      const fy = fiscalYearRange(2026, 7);
      expect(fy.start.toISOString()).toBe("2026-06-30T18:00:00.000Z");
      expect(fy.end.toISOString()).toBe("2027-06-30T17:59:59.999Z");
    } finally {
      if (prevTz === undefined) {
        delete process.env.TZ;
      } else {
        process.env.TZ = prevTz;
      }
    }
  });
});

describe("Phase 14 — Startup environment validation (Zod)", () => {
  it("lists all missing required environment variables clearly", () => {
    expect(() => validateServerEnv({ NODE_ENV: "production" })).toThrow(
      /DATABASE_URL[\s\S]*DIRECT_URL[\s\S]*AUTH_SECRET/,
    );
  });

  it("rejects short AUTH_SECRET and invalid AUTH_URL", () => {
    expect(() =>
      validateServerEnv({
        NODE_ENV: "production",
        DATABASE_URL: "postgresql://u:p@host-pooler/db?sslmode=require",
        DIRECT_URL: "postgresql://u:p@host/db?sslmode=require",
        AUTH_SECRET: "short",
        AUTH_URL: "not-a-url",
      }),
    ).toThrow(/AUTH_SECRET[\s\S]*AUTH_URL/);
  });

  it("succeeds when all required variables are valid", () => {
    const parsed = validateServerEnv({
      NODE_ENV: "production",
      DATABASE_URL: "postgresql://u:p@host-pooler/db?sslmode=require",
      DIRECT_URL: "postgresql://u:p@host/db?sslmode=require",
      AUTH_SECRET: "a-very-strong-secret-at-least-32-chars",
      AUTH_URL: "https://fardin-store.vercel.app",
    });
    expect(parsed.DATABASE_URL).toContain("-pooler");
    expect(parsed.AUTH_URL).toBe("https://fardin-store.vercel.app");
  });
});
