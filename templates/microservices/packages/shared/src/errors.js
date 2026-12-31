import { z } from "zod";

/**
 * An expected, client-facing error. `code` is a stable tag clients can branch on;
 * the message is for people. Anything else that's thrown is treated as a bug.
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

/** Sends a response in the standard shape: { success, message, data }. */
export function send(res, { status = 200, message = "OK", data = null, ...extra } = {}) {
  return res.status(status).json({ success: status < 400, message, data, ...extra });
}

/** Validates req.body / req.query / req.params with a zod schema (422 listing each field's problem). */
export const validate =
  (schema, source = "body") =>
  (req, _res, next) => {
    const result = schema.safeParse(req[source] ?? {});
    if (!result.success) {
      throw new ApiError(422, "Validation failed.", {
        code: "VALIDATION_ERROR",
        details: z.flattenError(result.error).fieldErrors,
      });
    }
    if (source === "query") Object.defineProperty(req, "query", { value: result.data });
    else req[source] = result.data;
    next();
  };

export const notFound = (req) => {
  throw ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`);
};

/** Turns well-known library errors into ApiErrors, so clients get a useful 4xx. */
function normalize(err) {
  if (err instanceof ApiError) return err;
  if (err.type === "entity.parse.failed")
    return new ApiError(400, "The request body isn't valid JSON.", { code: "INVALID_JSON" });
  if (err.type === "entity.too.large")
    return new ApiError(413, "The request body is too large.", { code: "PAYLOAD_TOO_LARGE" });
  if (err.name === "CastError") return new ApiError(400, `Invalid value for ${err.path}.`, { code: "INVALID_ID" });
  if (err.name === "ValidationError") {
    const details = Object.fromEntries(Object.values(err.errors ?? {}).map((e) => [e.path, [e.message]]));
    return new ApiError(422, "Validation failed.", { code: "VALIDATION_ERROR", details });
  }
  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue ?? {});
    return new ApiError(409, `${fields.join(", ") || "A unique field"} is already in use.`, {
      code: "DUPLICATE",
      details: { fields },
    });
  }
  return err;
}

/** The error middleware. Unexpected errors are logged in full and hidden in production. */
export function errorHandler({ isProduction }) {
  // Express recognises an error handler by its four arguments.
  return (err, req, res, _next) => {
    const error = normalize(err);
    const expected = error instanceof ApiError;
    const status = expected ? error.statusCode : 500;
    if (!expected || status >= 500) (req.log ?? console).error({ err }, "Unhandled error");

    const data = {};
    if (expected && error.code) data.code = error.code;
    if (expected && error.details !== undefined) data.details = error.details;
    if (!expected && !isProduction) data.stack = err.stack;

    return send(res, {
      status,
      message: expected || !isProduction ? error.message : "Something went wrong. Please try again later.",
      data: Object.keys(data).length ? data : null,
      requestId: req.id,
    });
  };
}
