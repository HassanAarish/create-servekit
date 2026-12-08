import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/** Signs a login token for a user. */
export const signToken = (user) =>
  jwt.sign({ sub: user._id.toString(), v: user.tokenVersion ?? 0 }, env.JWT_SECRET, { expiresIn: env.JWT_EXPIRES_IN });

/** Returns the token's payload, or throws (expired, tampered with, …). */
export const verifyToken = (token) => jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] });
