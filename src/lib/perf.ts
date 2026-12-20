import { AsyncLocalStorage } from "node:async_hooks";

interface PerfContext {
  queryCount: number;
}

const globalForPerf = globalThis as unknown as {
  __fardinPerfStorage?: AsyncLocalStorage<PerfContext>;
};

const perfStorage =
  globalForPerf.__fardinPerfStorage ?? new AsyncLocalStorage<PerfContext>();
globalForPerf.__fardinPerfStorage = perfStorage;

export const isPerfLoggingEnabled = (): boolean =>
  process.env.NODE_ENV === "development" || process.env.PERF_MEASURE === "1";

/**
 * Called by the dev-only Prisma query extension whenever a DB query executes.
 */
export function recordDbQuery(): void {
  const ctx = perfStorage.getStore();
  if (ctx) {
    ctx.queryCount += 1;
  }
}

export interface PerfMeasurement<T> {
  result: T;
  durationMs: number;
  queryCount: number;
}

/**
 * Measures execution time and Prisma query count for a server page/action loader.
 * Zero overhead in production (passes straight through without AsyncLocalStorage).
 */
export async function measurePageLoad<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<T> {
  if (!isPerfLoggingEnabled()) {
    return fn();
  }

  const ctx: PerfContext = { queryCount: 0 };
  const start = performance.now();
  try {
    return await perfStorage.run(ctx, fn);
  } finally {
    const ms = Math.round(performance.now() - start);
    console.info(
      `[perf] ${label} — ${ms}ms (${ctx.queryCount} ${ctx.queryCount === 1 ? "query" : "queries"})`,
    );
  }
}

/**
 * Returns both result and timing metrics (used by benchmark scripts).
 */
export async function measureWithStats<T>(
  fn: () => Promise<T>,
): Promise<PerfMeasurement<T>> {
  const ctx: PerfContext = { queryCount: 0 };
  const start = performance.now();
  const result = await perfStorage.run(ctx, fn);
  const durationMs = Math.round(performance.now() - start);
  return { result, durationMs, queryCount: ctx.queryCount };
}
