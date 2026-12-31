import { rateLimit } from "express-rate-limit";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

export const MINUTE = 60 * 1000;

/**
 * The one way to make a rate limiter, so every limiter sends the same headers and
 * a blocked request gets a 429 in the API's usual error shape (code TOO_MANY_REQUESTS).
 * Put each feature's limiters in middlewares/rateLimiters/<feature>.limiters.js.
 *
 * @param {object} options
 * @param {number} options.windowMs  length of the window, e.g. 15 * MINUTE
 * @param {number} options.limit     requests allowed per window
 * @param {"ip" | "user"} [options.per]  "user" counts per account and must come after requireAuth
 * @param {boolean} [options.relaxInTests]  false keeps the real limit in tests, to test the limiter itself
 */
export function createRateLimiter({ windowMs, limit, per = "ip", relaxInTests = true }) {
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
