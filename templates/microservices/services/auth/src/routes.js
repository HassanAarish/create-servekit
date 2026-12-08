import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { requireUser, send, validate } from "@microservices-backend/shared";

const email = z.email("Enter a valid email address.").trim().toLowerCase();
const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(100),
  email,
  password: z.string().min(8, "Use at least 8 characters.").max(128),
});
const loginSchema = z.object({ email, password: z.string().min(1, "Password is required.") });

/** Mounted at /api/v1/auth; reached through the gateway. */
export function authRoutes({ env, auth }) {
  const router = Router();
  // Slows down password guessing: 20 attempts per 15 minutes per client.
  const limiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: env.isTest ? 1000 : 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  });

  router.post("/signup", limiter, validate(signupSchema), async (req, res) => {
    const { user, token } = await auth.signup(req.body);
    send(res, { status: 201, message: "Account created.", data: { user, token } });
  });

  router.post("/login", limiter, validate(loginSchema), async (req, res) => {
    const { user, token } = await auth.login(req.body);
    send(res, { message: "Logged in.", data: { user, token } });
  });

  router.get("/me", requireUser, async (req, res) => {
    send(res, { data: { user: await auth.me(req.user.id) } });
  });

  return router;
}
