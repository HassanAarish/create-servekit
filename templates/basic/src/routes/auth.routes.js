import { Router } from "express";
import * as auth from "../controllers/auth.controller.js";
import { requireAuth } from "../middlewares/auth.js";
import { authLimiter, changePasswordLimiter } from "../middlewares/rateLimiters/auth.limiters.js";
import { validate } from "../middlewares/validate.js";
import { changePasswordSchema, loginSchema, signupSchema } from "../validations/auth.validations.js";

// Mounted at /api/v1/auth (see routes/index.js: the file name gives the path).
// Wiring only: limiter -> auth -> validate(schema) -> controller.
const router = Router();

router.post("/signup", authLimiter, validate(signupSchema), auth.signup);
router.post("/login", authLimiter, validate(loginSchema), auth.login);
router.get("/me", requireAuth, auth.me);
// The per-user limiter runs after requireAuth, which sets req.user.
router.post(
  "/change-password",
  requireAuth,
  changePasswordLimiter,
  validate(changePasswordSchema),
  auth.changePassword,
);

export default router;
