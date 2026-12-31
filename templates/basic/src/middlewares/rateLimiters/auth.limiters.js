import { createRateLimiter, MINUTE } from "./createRateLimiter.js";

/** Slows down password guessing on signup and login: 20 attempts per 15 minutes per IP. */
export const authLimiter = createRateLimiter({ windowMs: 15 * MINUTE, limit: 20 });

/**
 * Changing the password asks for the current one, which is what stops someone holding a stolen
 * token from taking over the account: 5 tries per 15 minutes per user. Kept strict in tests,
 * which check it.
 */
export const changePasswordLimiter = createRateLimiter({
  windowMs: 15 * MINUTE,
  limit: 5,
  per: "user",
  relaxInTests: false,
});
