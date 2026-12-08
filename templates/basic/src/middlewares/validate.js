import { z } from "zod";
import { ApiError } from "../utils/ApiError.js";

/**
 * Validates and cleans req.body, req.query or req.params with a zod schema.
 * Invalid input gets a 422 listing each field's problem; valid input replaces the
 * original, so handlers only ever see cleaned data (trimmed, lower-cased, defaults…).
 *
 *   router.post("/signup", validate(signupSchema), controller.signup);
 *   router.get("/", validate(listSchema, "query"), controller.list);
 */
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
    // req.query is a getter in Express 5, so it can't be reassigned.
    if (source === "query") Object.defineProperty(req, "query", { value: result.data });
    else req[source] = result.data;
    next();
  };
