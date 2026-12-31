import { z } from "zod";

const email = z.email("Enter a valid email address.").trim().toLowerCase();

export const signupSchema = z.object({
  name: z.string().trim().min(1, "Name is required.").max(100),
  email,
  password: z.string().min(8, "Use at least 8 characters.").max(128),
});
export const loginSchema = z.object({ email, password: z.string().min(1, "Password is required.") });
