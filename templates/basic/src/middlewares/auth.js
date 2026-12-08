import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { verifyToken } from "../utils/token.js";

/**
 * Only lets requests with a valid login token through, and loads the user into req.user.
 *
 * Expects "Authorization: Bearer <token>". The user is re-read on every request, so a
 * deleted account, or a token issued before the last password change, is refused at once.
 *
 *   router.get("/me", requireAuth, controller.me);   // one route
 *   router.use(requireAuth);                          // every route in a router
 */
export const requireAuth = async (req, _res, next) => {
  const [scheme, token] = (req.get("authorization") ?? "").split(" ");
  if (scheme !== "Bearer" || !token) throw ApiError.unauthorized("You are not logged in.", { code: "NO_TOKEN" });

  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    if (err.name === "TokenExpiredError")
      throw ApiError.unauthorized("Your session has expired. Please log in again.", { code: "TOKEN_EXPIRED" });
    throw ApiError.unauthorized("Invalid login token.", { code: "INVALID_TOKEN" });
  }

  const user = await User.findById(payload.sub).select("+tokenVersion");
  if (!user) throw ApiError.unauthorized("This account no longer exists.", { code: "USER_NOT_FOUND" });
  if (payload.v !== (user.tokenVersion ?? 0)) {
    throw ApiError.unauthorized("Your password was changed. Please log in again.", { code: "TOKEN_REVOKED" });
  }

  req.user = user;
  next();
};

/**
 * Only lets users with one of these roles through. Use after requireAuth.
 *   router.use(requireAuth, requireRole("admin"));
 */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw ApiError.forbidden();
    next();
  };
