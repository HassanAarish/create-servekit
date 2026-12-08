import { z } from "zod";

/**
 * Every setting the app reads, validated once at startup. A missing or invalid
 * value stops the server with one message that lists every problem.
 * Copy .env.example to .env to get started.
 */
const MONGO_HELP = "MONGO_URI is required, e.g. mongodb://localhost:27017/my-app";
// @feature auth
const JWT_HELP = "JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48";
// @end

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  PORT: z.coerce.number({ error: "PORT must be a number" }).int().positive().default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).optional(),

  MONGO_URI: z.string({ error: MONGO_HELP }).min(1, MONGO_HELP),

  // @feature auth
  JWT_SECRET: z.string({ error: JWT_HELP }).min(32, JWT_HELP),
  JWT_EXPIRES_IN: z.string().default("7d"),
  // @end

  /** Browser origins allowed to call the API, comma-separated. Empty = any origin outside production. */
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    ),
  /** Number of proxies in front of the app (load balancer, nginx…). Leave empty if none. */
  TRUST_PROXY: z.coerce.number().int().min(0).optional(),
});

export function loadEnv(source = process.env) {
  // An empty value (e.g. "LOG_LEVEL=" in .env) means "not set", so the default applies.
  const values = Object.fromEntries(Object.entries(source).filter(([, value]) => value !== ""));
  const result = schema.safeParse(values);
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

export const env = (() => {
  try {
    return loadEnv();
  } catch (err) {
    // A configuration problem, not a bug: print the list of problems without a stack trace.
    console.error(err.message);
    process.exit(1);
  }
})();
