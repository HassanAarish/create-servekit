import { z } from "zod";
import { csv, loadEnvOrExit } from "@microservices-backend/shared";

export const gatewayEnv = {
  GATEWAY_PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z
    .string({ error: "JWT_SECRET is required (at least 32 characters): openssl rand -base64 48" })
    .min(32, "JWT_SECRET must be at least 32 characters. Generate one with: openssl rand -base64 48"),
  AUTH_URL: z.url().default("http://localhost:3001"),
  NOTES_URL: z.url().default("http://localhost:3002"),
  /** Browser origins allowed to call the API. Empty = any origin outside production. */
  CORS_ORIGINS: csv,
  /** Number of proxies in front of the gateway (load balancer, nginx). */
  TRUST_PROXY: z.coerce.number().int().min(0).optional(),
};

export const loadGatewayEnv = () => loadEnvOrExit(gatewayEnv);
