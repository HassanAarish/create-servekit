import { ApiError } from "./errors.js";

/**
 * The gateway checks the login token and passes the user on in these headers. It always
 * removes them from incoming requests first, so clients can't set them themselves.
 * Services must only be reachable through the gateway (in Docker Compose, only the
 * gateway has a public port).
 */
export const USER_ID_HEADER = "x-user-id";
export const USER_ROLE_HEADER = "x-user-role";

/** Requires a signed-in user and sets req.user = { id, role }. */
export const requireUser = (req, _res, next) => {
  const id = req.get(USER_ID_HEADER);
  if (!id) throw ApiError.unauthorized("You are not logged in.", { code: "NO_TOKEN" });
  req.user = { id, role: req.get(USER_ROLE_HEADER) ?? "user" };
  next();
};

/** Only lets users with one of these roles through. Use after requireUser. */
export const requireRole =
  (...roles) =>
  (req, _res, next) => {
    if (!req.user || !roles.includes(req.user.role)) throw ApiError.forbidden();
    next();
  };
