import { z } from "zod";
import { email, name } from "./common.validations.js";

/** The rules for a new password: signup and change password. */
const newPassword = z.string().min(8, "Use at least 8 characters.").max(128);

export const signupSchema = z.object({ name, email, password: newPassword });
export const loginSchema = z.object({ email, password: z.string().min(1, "Password is required.") });
export const changePasswordSchema = z.object({ currentPassword: z.string().min(1), newPassword });
