const MAX_FAILED_ATTEMPTS = 5;
const WINDOW_MS = 10 * 60 * 1000; // 10 minutes

const globalForRateLimit = globalThis as unknown as {
  loginAttempts: Map<string, number[]> | undefined;
};

const loginAttempts =
  globalForRateLimit.loginAttempts ?? new Map<string, number[]>();

if (process.env.NODE_ENV !== "production") {
  globalForRateLimit.loginAttempts = loginAttempts;
}

function normalizeKey(phone: string): string {
  return phone.trim();
}

function pruneOldAttempts(timestamps: number[], now: number): number[] {
  const cutoff = now - WINDOW_MS;
  return timestamps.filter((ts) => ts > cutoff);
}

export function isLoginRateLimited(
  phone: string,
  now = Date.now(),
): { limited: boolean; remainingSeconds: number } {
  const key = normalizeKey(phone);
  const existing = loginAttempts.get(key);
  if (!existing || existing.length === 0) {
    return { limited: false, remainingSeconds: 0 };
  }

  const recent = pruneOldAttempts(existing, now);
  if (recent.length === 0) {
    loginAttempts.delete(key);
    return { limited: false, remainingSeconds: 0 };
  }

  loginAttempts.set(key, recent);

  if (recent.length >= MAX_FAILED_ATTEMPTS) {
    const oldest = recent[0]!;
    const remainingMs = Math.max(0, oldest + WINDOW_MS - now);
    return {
      limited: true,
      remainingSeconds: Math.ceil(remainingMs / 1000),
    };
  }

  return { limited: false, remainingSeconds: 0 };
}

export function recordFailedLogin(phone: string, now = Date.now()): void {
  const key = normalizeKey(phone);
  const existing = loginAttempts.get(key) ?? [];
  const recent = pruneOldAttempts(existing, now);
  recent.push(now);
  loginAttempts.set(key, recent);
}

export function clearLoginAttempts(phone: string): void {
  loginAttempts.delete(normalizeKey(phone));
}
