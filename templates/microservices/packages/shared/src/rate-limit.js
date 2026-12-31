import { rateLimit } from "express-rate-limit";
import { ApiError } from "./errors.js";

export const MINUTE = 60 * 1000;

/**
 * The one way to make a rate limiter, so every limiter sends the same headers and a
 * blocked request gets a 429 in the usual error shape (code TOO_MANY_REQUESTS).
 * Put a service's limiters in its src/limiters.js.
 *
 * @param {object} options
 * @param {{ isTest: boolean }} options.env  the service's env
 * @param {number} options.windowMs  length of the window, e.g. 15 * MINUTE
 * @param {number} options.limit     requests allowed per window
 * @param {"ip" | "user"} [options.per]  "user" counts per account and must come after requireUser
 * @param {boolean} [options.relaxInTests]  false keeps the real limit in tests, to test the limiter itself
 */
export function createRateLimiter({ env, windowMs, limit, per = "ip", relaxInTests = true }) {
  return rateLimit({
    windowMs,
    limit: env.isTest && relaxInTests ? 10_000 : limit,
    // Counting per user means switching IPs doesn't reset the count.
    ...(per === "user" && { keyGenerator: (req) => `user:${req.user.id}` }),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // Through the error middleware, like every other error.
    handler: (_req, _res, next) => next(ApiError.tooManyRequests()),
  });
}
