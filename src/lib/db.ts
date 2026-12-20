import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@/generated/prisma/client";
import { ensureServerEnv } from "@/lib/env";
import { isPerfLoggingEnabled, recordDbQuery } from "@/lib/perf";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const env = ensureServerEnv();

  // Serverless-friendly pool config targeting Neon's pooled DATABASE_URL
  const adapter = new PrismaNeon({
    connectionString: env?.DATABASE_URL ?? process.env.DATABASE_URL,
    max: 10,
    idleTimeoutMillis: 15_000,
    connectionTimeoutMillis: 10_000,
  });

  const base = new PrismaClient({ adapter });

  // Dev-only query counting for server-side perf timing logs (zero prod overhead)
  if (isPerfLoggingEnabled()) {
    return base.$extends({
      query: {
        $allModels: {
          async $allOperations({ args, query }) {
            recordDbQuery();
            return query(args);
          },
        },
      },
    }) as unknown as PrismaClient;
  }

  return base;
}

// Always cache a single PrismaClient instance on globalThis (both dev & warm production lambdas)
export const prisma = globalForPrisma.prisma ?? createPrismaClient();
export const db = prisma;
globalForPrisma.prisma = prisma;
