/**
 * An expected, client-facing error: bad input, not found, forbidden…
 *
 * `code` is a stable, machine-readable tag (e.g. "EMAIL_TAKEN") that frontends can
 * branch on; the message is for people and may change. `details` carries extra
 * structured context, such as which fields failed validation.
 *
 * Throw it anywhere (controllers, services, middleware). The error middleware turns
 * it into a response. Any other error is treated as a bug: logged in full and, in
 * production, hidden behind a generic 500.
 */
export class ApiError extends Error {
  constructor(statusCode, message, { code, details } = {}) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message, options) {
    return new ApiError(400, message, { code: "BAD_REQUEST", ...options });
  }
  static unauthorized(message = "You are not logged in.", options) {
    return new ApiError(401, message, { code: "UNAUTHORIZED", ...options });
  }
  static forbidden(message = "You don't have permission to do this.", options) {
    return new ApiError(403, message, { code: "FORBIDDEN", ...options });
  }
  static notFound(message = "Not found.", options) {
    return new ApiError(404, message, { code: "NOT_FOUND", ...options });
  }
  static conflict(message, options) {
    return new ApiError(409, message, { code: "CONFLICT", ...options });
  }
  static tooManyRequests(message = "Too many attempts. Try again later.", options) {
    return new ApiError(429, message, { code: "TOO_MANY_REQUESTS", ...options });
  }
}
