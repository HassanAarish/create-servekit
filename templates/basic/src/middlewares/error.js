import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";
import { send } from "../utils/response.js";

/** 404 for anything no route matched. Register after all routes. */
export const notFound = (req) => {
  throw ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`);
};

/** Turns well-known library errors into ApiErrors, so clients get a useful 4xx instead of a 500. */
function normalize(err) {
  if (err instanceof ApiError) return err;

  if (err.type === "entity.parse.failed")
    return new ApiError(400, "The request body isn't valid JSON.", { code: "INVALID_JSON" });
  if (err.type === "entity.too.large")
    return new ApiError(413, "The request body is too large.", { code: "PAYLOAD_TOO_LARGE" });

  // Mongoose: an invalid ObjectId and similar.
  if (err.name === "CastError") return new ApiError(400, `Invalid value for ${err.path}.`, { code: "INVALID_ID" });

  // Mongoose schema validation.
  if (err.name === "ValidationError") {
    const details = Object.fromEntries(Object.values(err.errors ?? {}).map((e) => [e.path, [e.message]]));
    return new ApiError(422, "Validation failed.", { code: "VALIDATION_ERROR", details });
  }

  // MongoDB unique index violation.
  if (err.code === 11000) {
    const fields = Object.keys(err.keyValue ?? {});
    return new ApiError(409, `${fields.join(", ") || "A unique field"} is already in use.`, {
      code: "DUPLICATE",
      details: { fields },
    });
  }

  return err;
}

/**
 * The global error handler. ApiErrors are safe to show to clients. Anything else is
 * a bug: it's logged in full, and in production the client only gets a generic 500,
 * so stack traces and query details never leak.
 */
// Express recognises an error handler by its four arguments.
export const errorHandler = (err, req, res, _next) => {
  const error = normalize(err);
  const expected = error instanceof ApiError;
  const status = expected ? error.statusCode : 500;

  if (!expected || status >= 500) (req.log ?? console).error({ err }, "Unhandled error");

  const data = {};
  if (expected && error.code) data.code = error.code;
  if (expected && error.details !== undefined) data.details = error.details;
  if (!expected && !env.isProduction) data.stack = err.stack;

  return send(res, {
    status,
    message: expected || !env.isProduction ? error.message : "Something went wrong. Please try again later.",
    data: Object.keys(data).length ? data : null,
    requestId: req.id,
  });
};
