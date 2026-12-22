import { z } from "zod";

const UPPERCASE_REGEX = /\p{Lu}/u;
const LOWERCASE_REGEX = /\p{Ll}/u;
const NUMBER_REGEX = /\p{Nd}/u;
const SPECIAL_CHAR_REGEX = /[^\p{L}\p{Nd}\s]/u;

export const fullNameSchema = z
  .string({ error: "Full name is required." })
  .trim()
  .min(1, "Full name is required.")
  .max(100, "Full name must be at most 100 characters.");

export const passwordPolicySchema = z
  .string({ error: "Password is required." })
  .min(8, "Password must be at least 8 characters long.")
  .max(128, "Password must be at most 128 characters long.")
  .refine((val) => UPPERCASE_REGEX.test(val), {
    message: "Password must include at least one uppercase letter."
  })
  .refine((val) => LOWERCASE_REGEX.test(val), {
    message: "Password must include at least one lowercase letter."
  })
  .refine((val) => NUMBER_REGEX.test(val), {
    message: "Password must include at least one number."
  })
  .refine((val) => SPECIAL_CHAR_REGEX.test(val), {
    message: "Password must include at least one special character."
  });

export const registerSchema = z.strictObject({
  fullName: fullNameSchema,
  email: z
    .string({ error: "Email is required." })
    .trim()
    .min(1, "Email is required.")
    .max(254, "Email must be at most 254 characters.")
    .email("Please enter a valid email address.")
    .transform((val) => val.toLowerCase()),
  password: passwordPolicySchema
});

export const loginSchema = z.strictObject({
  email: z
    .string({ error: "Email is required." })
    .trim()
    .min(1, "Email is required.")
    .max(254, "Email must be at most 254 characters.")
    .email("Please enter a valid email address.")
    .transform((val) => val.toLowerCase()),
  password: z
    .string({ error: "Password is required." })
    .min(1, "Password is required.")
    .max(128, "Password must be at most 128 characters long."),
  rememberMe: z.boolean().optional().default(false)
});

export const changePasswordSchema = z.strictObject({
  currentPassword: z
    .string({ error: "Current password is required." })
    .min(1, "Current password is required.")
    .max(128, "Password must be at most 128 characters long."),
  newPassword: passwordPolicySchema
});

export const emailInputSchema = z
  .string({ error: "Email is required." })
  .trim()
  .min(1, "Email is required.")
  .max(254, "Email must be at most 254 characters.")
  .email("Please enter a valid email address.")
  .transform((val) => val.toLowerCase());

export const tokenSchema = z
  .string({ error: "Verification or reset token is required." })
  .trim()
  .min(20, "Invalid or expired token.")
  .max(256, "Invalid or expired token.")
  .regex(/^[A-Za-z0-9_-]+$/, "Invalid or expired token.");

export const verifyEmailSchema = z.strictObject({
  token: tokenSchema
});

export const resendVerificationSchema = z.strictObject({
  email: emailInputSchema
});

export const forgotPasswordSchema = z.strictObject({
  email: emailInputSchema
});

export const resetPasswordSchema = z.strictObject({
  token: tokenSchema,
  newPassword: passwordPolicySchema
});
