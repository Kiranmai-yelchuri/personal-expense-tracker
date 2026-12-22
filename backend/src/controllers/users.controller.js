import {
  emptyUserQuerySchema,
  updateProfileSchema,
  updatePreferencesSchema
} from "../validators/users.validators.js";
import {
  UserError,
  getUserProfile,
  updateUserProfile,
  updateUserPreferences
} from "../services/users.service.js";

function sendValidationError(res, zodError) {
  const firstIssue = zodError.issues?.[0];
  return res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: firstIssue?.message || "Invalid request payload."
    }
  });
}

function handleControllerError(res, next, error) {
  if (error instanceof UserError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message
      }
    });
  }

  if (
    error?.code === "P1001" ||
    error?.code === "P1002" ||
    error?.code === "P1008" ||
    error?.name === "PrismaClientInitializationError"
  ) {
    return res.status(503).json({
      error: {
        code: "DATABASE_UNAVAILABLE",
        message: "Database is temporarily unavailable. Please try again."
      }
    });
  }

  return next(error);
}

export function createUsersController({ prisma }) {
  async function getMe(req, res, next) {
    res.set("Cache-Control", "no-store");

    const queryParsed = emptyUserQuerySchema.safeParse(req.query);
    if (!queryParsed.success) {
      return sendValidationError(res, queryParsed.error);
    }

    try {
      const user = await getUserProfile(req.auth.user.id, { prisma });
      return res.status(200).json({ user });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function updateMe(req, res, next) {
    res.set("Cache-Control", "no-store");

    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const user = await updateUserProfile(req.auth.user.id, parsed.data, { prisma });
      return res.status(200).json({
        message: "Profile updated successfully.",
        user
      });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function updatePreferences(req, res, next) {
    res.set("Cache-Control", "no-store");

    const parsed = updatePreferencesSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const preferences = await updateUserPreferences(req.auth.user.id, parsed.data, { prisma });
      return res.status(200).json({
        message: "Preferences updated successfully.",
        preferences
      });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  return {
    getMe,
    updateMe,
    updatePreferences
  };
}
