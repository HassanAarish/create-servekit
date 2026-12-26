import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { env } from "../config/env.js";
import * as auth from "../controllers/auth.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { validate } from "../middlewares/validate.js";
import { ApiError } from "../utils/ApiError.js";

// Mounted at /api/v1/auth (see routes/index.js: the file name gives the path).
const router = Router();

const email = z.email("Enter a valid email address.").trim().toLowerCase();
const password = z.string().min(8, "Use at least 8 characters.").max(128);

const signupSchema = z.object({ name: z.string().trim().min(1, "Name is required.").max(100), email, password });
const loginSchema = z.object({ email, password: z.string().min(1, "Password is required.") });
const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword: password });

// A blocked request goes through the error middleware, so a 429 has the same shape as every other error.
const tooManyRequests = (_req, _res, next) => next(ApiError.tooManyRequests());

// Slows down password guessing: 20 attempts per 15 minutes per IP.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.isTest ? 1000 : 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: tooManyRequests,
});

// Changing the password asks for the current one, which is what stops someone holding a stolen
// token from taking over the account. 5 tries per 15 minutes per user, counted by user rather
// than IP, so switching IPs doesn't reset it. Runs after requireAuth, which sets req.user.
const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  keyGenerator: (req) => req.user.id,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: tooManyRequests,
});

router.post("/signup", authLimiter, validate(signupSchema), auth.signup);
router.post("/login", authLimiter, validate(loginSchema), auth.login);
router.get("/me", requireAuth, auth.me);
router.post(
  "/change-password",
  requireAuth,
  changePasswordLimiter,
  validate(changePasswordSchema),
  auth.changePassword,
);

export default router;
