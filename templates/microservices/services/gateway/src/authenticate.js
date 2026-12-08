import jwt from "jsonwebtoken";
import { ApiError, USER_ID_HEADER, USER_ROLE_HEADER } from "@microservices-backend/shared";

/**
 * Checks the login token once, here, and passes the user to the services in headers.
 * Identity headers sent by the client are always removed first, so they can't be faked.
 */
export function authenticate({ secret, required }) {
  return (req, _res, next) => {
    delete req.headers[USER_ID_HEADER];
    delete req.headers[USER_ROLE_HEADER];

    const [scheme, token] = (req.get("authorization") ?? "").split(" ");
    if (scheme !== "Bearer" || !token) {
      if (required) throw ApiError.unauthorized("You are not logged in.", { code: "NO_TOKEN" });
      return next();
    }

    let payload;
    try {
      payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
    } catch (err) {
      if (err.name === "TokenExpiredError") {
        throw ApiError.unauthorized("Your session has expired. Please log in again.", { code: "TOKEN_EXPIRED" });
      }
      throw ApiError.unauthorized("Invalid login token.", { code: "INVALID_TOKEN" });
    }
    req.headers[USER_ID_HEADER] = payload.sub;
    req.headers[USER_ROLE_HEADER] = payload.role ?? "user";
    next();
  };
}
