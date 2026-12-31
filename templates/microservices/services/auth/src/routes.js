import { Router } from "express";
import { requireUser, send, validate } from "@microservices-backend/shared";
import { authLimiters } from "./limiters.js";
import { loginSchema, signupSchema } from "./validations.js";

/** Mounted at /api/v1/auth; reached through the gateway. Schemas and limiters live in their own files. */
export function authRoutes({ env, auth }) {
  const router = Router();
  const { authLimiter } = authLimiters(env);

  router.post("/signup", authLimiter, validate(signupSchema), async (req, res) => {
    const { user, token } = await auth.signup(req.body);
    send(res, { status: 201, message: "Account created.", data: { user, token } });
  });

  router.post("/login", authLimiter, validate(loginSchema), async (req, res) => {
    const { user, token } = await auth.login(req.body);
    send(res, { message: "Logged in.", data: { user, token } });
  });

  router.get("/me", requireUser, async (req, res) => {
    send(res, { data: { user: await auth.me(req.user.id) } });
  });

  return router;
}
