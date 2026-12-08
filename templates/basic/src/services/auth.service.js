import bcrypt from "bcryptjs";
import { User } from "../models/user.model.js";
import { ApiError } from "../utils/ApiError.js";
import { signToken } from "../utils/token.js";

/**
 * Business logic lives in services: no req/res here, so the same functions can be
 * used from routes, scripts, jobs and tests.
 */

export async function signup({ name, email, password }) {
  if (await User.exists({ email }))
    throw ApiError.conflict("An account with this email already exists.", { code: "EMAIL_TAKEN" });
  const user = await User.create({ name, email, password });
  return { user, token: signToken(user) };
}

// Checked against when the email is unknown, so a wrong email takes as long as a wrong
// password and the response time doesn't reveal which emails have accounts.
const dummyHash = bcrypt.hash("timing-equaliser", 12);

export async function login({ email, password }) {
  const user = await User.findOne({ email }).select("+password");
  const valid = user ? await user.checkPassword(password) : (await bcrypt.compare(password, await dummyHash), false);
  if (!user || !valid) throw ApiError.unauthorized("Email or password is incorrect.", { code: "INVALID_CREDENTIALS" });
  return { user, token: signToken(user) };
}

export async function changePassword(user, { currentPassword, newPassword }) {
  const withPassword = await User.findById(user._id).select("+password +tokenVersion");
  if (!(await withPassword.checkPassword(currentPassword))) {
    throw ApiError.badRequest("Your current password is incorrect.", { code: "WRONG_PASSWORD" });
  }
  withPassword.password = newPassword;
  await withPassword.save(); // raises tokenVersion: every other session is signed out
  return { user: withPassword, token: signToken(withPassword) };
}
