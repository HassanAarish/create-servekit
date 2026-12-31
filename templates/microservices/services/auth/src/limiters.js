import { createRateLimiter, MINUTE } from "@microservices-backend/shared";

/** The auth service's rate limiters, made with the shared factory. */
export function authLimiters(env) {
  return {
    /** Slows down password guessing on signup and login: 20 attempts per 15 minutes per client. */
    authLimiter: createRateLimiter({ env, windowMs: 15 * MINUTE, limit: 20 }),
  };
}
