import * as authService from "../services/auth.service.js";
import { send } from "../utils/response.js";

/**
 * Controllers translate HTTP into service calls and back. Express 5 passes errors
 * thrown in async handlers to the error middleware, so no try/catch is needed.
 */

export async function signup(req, res) {
  const { user, token } = await authService.signup(req.body);
  return send(res, { status: 201, message: "Account created.", data: { user, token } });
}

export async function login(req, res) {
  const { user, token } = await authService.login(req.body);
  return send(res, { message: "Logged in.", data: { user, token } });
}

export async function me(req, res) {
  return send(res, { data: { user: req.user } });
}

export async function changePassword(req, res) {
  const { user, token } = await authService.changePassword(req.user, req.body);
  return send(res, { message: "Password changed. Other sessions have been signed out.", data: { user, token } });
}
