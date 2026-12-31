import { z } from "zod";

/**
 * Pieces that several schemas share. Build each feature's schemas from these in
 * src/validations/<feature>.validations.js, and use them in routes with validate():
 *
 *   router.get("/:id", validate(z.object({ id: objectId }), "params"), posts.get);
 */
export const email = z.email("Enter a valid email address.").trim().toLowerCase();
export const name = z.string().trim().min(1, "Name is required.").max(100);
export const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Not a valid ID.");
