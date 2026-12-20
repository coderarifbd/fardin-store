import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z
    .string()
    .trim()
    .min(1, "DATABASE_URL is required (Neon pooled connection string)"),
  DIRECT_URL: z
    .string()
    .trim()
    .min(1, "DIRECT_URL is required (Neon direct connection string for migrations)"),
  AUTH_SECRET: z
    .string()
    .trim()
    .min(16, "AUTH_SECRET is required (at least 16 characters)"),
  AUTH_URL: z
    .string()
    .trim()
    .url("AUTH_URL must be a valid URL when set")
    .optional()
    .or(z.literal("")),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;

let validatedEnv: ServerEnv | null = null;

/**
 * Validates required server environment variables using Zod and throws a
 * clear, actionable error listing every missing or invalid variable.
 */
export function validateServerEnv(
  env: NodeJS.ProcessEnv = process.env,
): ServerEnv {
  const result = serverEnvSchema.safeParse({
    DATABASE_URL: env.DATABASE_URL ?? "",
    DIRECT_URL: env.DIRECT_URL ?? "",
    AUTH_SECRET: env.AUTH_SECRET ?? "",
    AUTH_URL: env.AUTH_URL ?? undefined,
  });

  if (!result.success) {
    const missingOrInvalid = result.error.issues.map((issue) => {
      const key = issue.path.join(".") || "ENV";
      return `  - ${key}: ${issue.message}`;
    });
    throw new Error(
      `Missing or invalid environment variables:\n${missingOrInvalid.join("\n")}\nSee .env.example for required configuration.`,
    );
  }

  return result.data;
}

/**
 * Lazily validates environment once on server startup.
 * Skips throwing during isolated unit tests (VITEST=true) that inject mock DBs.
 */
export function ensureServerEnv(): ServerEnv | null {
  if (validatedEnv) return validatedEnv;
  if (process.env.VITEST === "true" && !process.env.DATABASE_URL) {
    return null;
  }
  validatedEnv = validateServerEnv(process.env);
  return validatedEnv;
}
