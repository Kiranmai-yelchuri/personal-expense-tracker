import { z } from "zod";
import { fullNameSchema } from "./auth.validators.js";

export const emptyUserQuerySchema = z.strictObject({});

export const updateProfileSchema = z.strictObject({
  fullName: fullNameSchema
});

export const updatePreferencesSchema = z.strictObject({
  themePreference: z.enum(["light", "dark"], {
    error: "Theme preference must be 'light' or 'dark'."
  })
});
