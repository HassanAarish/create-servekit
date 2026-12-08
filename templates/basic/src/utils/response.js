/**
 * Sends a response in the API's standard shape:
 *   { success: true, message: "…", data: … }
 *
 * Errors use the same shape with success: false (see middlewares/error.js),
 * so clients always read the same fields.
 */
export function send(res, { status = 200, message = "OK", data = null, ...extra } = {}) {
  return res.status(status).json({ success: status < 400, message, data, ...extra });
}
