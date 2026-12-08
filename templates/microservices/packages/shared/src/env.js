import { z } from "zod";

/** Settings every service has. Each service adds its own (see services/<name>/src/env.js). */
export const baseEnv = {
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),
};

/** A comma-separated list, e.g. CORS_ORIGINS=https://a.com,https://b.com */
export const csv = z
  .string()
  .default("")
  .transform((value) =>
    value
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean),
  );

/** A required string with one clear message whether it's missing or empty. */
export const required = (message) => z.string({ error: message }).min(1, message);

/**
 * Validates settings with a zod schema. Empty values (e.g. "LOG_LEVEL=" in .env) count
 * as not set. Throws one error listing every problem.
 */
export function loadEnv(shape, source = process.env) {
  const values = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = z.object({ ...baseEnv, ...shape }).safeParse(values);
  if (!result.success) {
    const problems = result.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`);
    throw new Error(`Invalid environment variables (see .env.example):\n${problems.join("\n")}`);
  }
  const env = result.data;
  return {
    ...env,
    isProduction: env.NODE_ENV === "production",
    isTest: env.NODE_ENV === "test",
    isDevelopment: env.NODE_ENV === "development",
  };
}

/** loadEnv for a service's startup: prints the problems and exits instead of throwing. */
export function loadEnvOrExit(shape, source = process.env) {
  try {
    return loadEnv(shape, source);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
