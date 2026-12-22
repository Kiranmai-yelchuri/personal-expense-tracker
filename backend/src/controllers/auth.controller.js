import {
  registerSchema,
  loginSchema,
  changePasswordSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema
} from "../validators/auth.validators.js";
import {
  AuthError,
  registerUser,
  loginUser,
  logoutSession,
  changePassword,
  requestVerificationResend,
  verifyEmailWithToken,
  requestPasswordReset,
  resetPasswordWithToken
} from "../services/auth.service.js";
import {
  VERIFICATION_TOKEN_TTL_HOURS,
  RESET_TOKEN_TTL_MINUTES
} from "../services/email-token.service.js";
import { getSessionCookieOptions, getClearSessionCookieOptions } from "../utils/cookies.js";

function formatValidationError(res, zodError) {
  const firstIssue = zodError.issues?.[0];
  return res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: firstIssue?.message || "Invalid request payload."
    }
  });
}

export function createAuthController({
  prisma,
  authConfig,
  emailService,
  issueCsrfToken,
  recordFailedLogin,
  recordFailedPasswordChange,
  reservePasswordChangeAttempt,
  releasePasswordChangeAttempt,
  reserveResendVerification,
  reserveForgotPassword,
  reserveVerifyTokenAttempt,
  releaseVerifyTokenAttempt,
  reserveResetTokenAttempt,
  releaseResetTokenAttempt
}) {
  function getCsrf(req, res) {
    res.set("Cache-Control", "no-store");
    const csrfToken = issueCsrfToken(req, res);
    return res.status(200).json({ csrfToken });
  }

  async function register(req, res, next) {
    res.set("Cache-Control", "no-store");
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    try {
      const result = await registerUser(parsed.data, { prisma });
      if (result.created && result.rawVerificationToken && emailService) {
        const verificationUrl = `${authConfig.appOrigin}/verify-email#token=${result.rawVerificationToken}`;
        await emailService.sendVerificationEmail({
          toEmail: result.user.email,
          fullName: result.user.fullName,
          verificationUrl,
          expiresInHours: VERIFICATION_TOKEN_TTL_HOURS
        });
      }
      console.info("[Auth] Registration request processed.");
      return res.status(202).json({
        message:
          "If your registration can be completed, please check your email for verification instructions."
      });
    } catch (error) {
      return next(error);
    }
  }

  async function login(req, res, next) {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    try {
      const result = await loginUser(parsed.data, {
        prisma,
        sessionTtlMs: authConfig.sessionTtlMs
      });

      res.cookie(
        authConfig.sessionCookieName,
        result.rawToken,
        getSessionCookieOptions({
          rememberMe: result.rememberMe,
          expiresAt: result.expiresAt,
          config: authConfig
        })
      );

      console.info(`[Auth] Login succeeded for user ${result.user.id}`);
      return res.status(200).json({
        message: "Login successful.",
        user: result.user
      });
    } catch (error) {
      if (error instanceof AuthError) {
        recordFailedLogin(req);
        console.warn(`[Auth] Login rejected (${error.code})`);
        return res.status(error.status).json({
          error: {
            code: error.code,
            message: error.message
          }
        });
      }
      return next(error);
    }
  }

  function me(req, res) {
    res.set("Cache-Control", "no-store");
    return res.status(200).json({
      user: req.auth.user
    });
  }

  async function logout(req, res, next) {
    try {
      const rawToken = req.auth?.rawToken || req.cookies?.[authConfig.sessionCookieName];
      await logoutSession(rawToken, { prisma });

      res.clearCookie(authConfig.sessionCookieName, getClearSessionCookieOptions(authConfig));
      res.clearCookie(authConfig.csrfCookieName, getClearSessionCookieOptions(authConfig));

      if (req.auth?.user?.id) {
        console.info(`[Auth] Logout succeeded for user ${req.auth.user.id}`);
      }
      return res.status(200).json({
        message: "Logged out successfully."
      });
    } catch (error) {
      return next(error);
    }
  }

  async function changePasswordHandler(req, res, next) {
    res.set("Cache-Control", "no-store");

    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    if (typeof reservePasswordChangeAttempt === "function") {
      const allowed = reservePasswordChangeAttempt(req, res);
      if (!allowed) {
        return;
      }
    }

    try {
      await changePassword(
        {
          userId: req.auth.user.id,
          rawToken: req.auth.rawToken,
          currentPassword: parsed.data.currentPassword,
          newPassword: parsed.data.newPassword
        },
        { prisma }
      );

      if (typeof releasePasswordChangeAttempt === "function") {
        releasePasswordChangeAttempt(req, { failed: false });
      }

      res.clearCookie(authConfig.sessionCookieName, getClearSessionCookieOptions(authConfig));
      res.clearCookie(authConfig.csrfCookieName, getClearSessionCookieOptions(authConfig));

      console.info(`[Auth] Password changed for user ${req.auth.user.id}`);
      return res.status(200).json({
        message: "Password changed successfully. Please sign in again.",
        requiresLogin: true
      });
    } catch (error) {
      const isIncorrectCurrentPassword =
        error instanceof AuthError && error.code === "CURRENT_PASSWORD_INCORRECT";

      if (typeof releasePasswordChangeAttempt === "function") {
        releasePasswordChangeAttempt(req, { failed: isIncorrectCurrentPassword });
      } else if (isIncorrectCurrentPassword && typeof recordFailedPasswordChange === "function") {
        recordFailedPasswordChange(req);
      }

      if (error instanceof AuthError) {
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
  }

  async function resendVerification(req, res, next) {
    res.set("Cache-Control", "no-store");
    const parsed = resendVerificationSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    if (typeof reserveResendVerification === "function") {
      req.body = { ...req.body, email: parsed.data.email };
      if (!reserveResendVerification(req, res)) {
        return;
      }
    }

    try {
      const result = await requestVerificationResend(parsed.data, { prisma });
      if (result.shouldSend && result.rawVerificationToken && emailService) {
        const verificationUrl = `${authConfig.appOrigin}/verify-email#token=${result.rawVerificationToken}`;
        await emailService.sendVerificationEmail({
          toEmail: result.user.email,
          fullName: result.user.fullName,
          verificationUrl,
          expiresInHours: VERIFICATION_TOKEN_TTL_HOURS
        });
      }

      console.info("[Auth] Verification resend request processed.");
      return res.status(202).json({
        message:
          "If the account exists and requires verification, verification instructions will be sent."
      });
    } catch (error) {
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
  }

  async function verifyEmail(req, res, next) {
    res.set("Cache-Control", "no-store");
    const parsed = verifyEmailSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    if (typeof reserveVerifyTokenAttempt === "function") {
      if (!reserveVerifyTokenAttempt(req, res)) {
        return;
      }
    }

    try {
      await verifyEmailWithToken(parsed.data, { prisma });
      if (typeof releaseVerifyTokenAttempt === "function") {
        releaseVerifyTokenAttempt(req, { failed: false });
      }
      console.info("[Auth] Email verification succeeded.");
      return res.status(200).json({
        message: "Email verified successfully. You can now sign in."
      });
    } catch (error) {
      const isInvalidToken =
        error instanceof AuthError && error.code === "INVALID_OR_EXPIRED_TOKEN";
      if (typeof releaseVerifyTokenAttempt === "function") {
        releaseVerifyTokenAttempt(req, { failed: isInvalidToken });
      }

      if (error instanceof AuthError) {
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
  }

  async function forgotPassword(req, res, next) {
    res.set("Cache-Control", "no-store");
    const parsed = forgotPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    if (typeof reserveForgotPassword === "function") {
      req.body = { ...req.body, email: parsed.data.email };
      if (!reserveForgotPassword(req, res)) {
        return;
      }
    }

    try {
      const result = await requestPasswordReset(parsed.data, { prisma });
      if (result.shouldSend && result.rawResetToken && emailService) {
        const resetUrl = `${authConfig.appOrigin}/reset-password#token=${result.rawResetToken}`;
        await emailService.sendPasswordResetEmail({
          toEmail: result.user.email,
          fullName: result.user.fullName,
          resetUrl,
          expiresInMinutes: RESET_TOKEN_TTL_MINUTES
        });
      }

      console.info("[Auth] Forgot-password request processed.");
      return res.status(202).json({
        message:
          "If an eligible account exists, password reset instructions will be sent to the registered email address."
      });
    } catch (error) {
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
  }

  async function resetPassword(req, res, next) {
    res.set("Cache-Control", "no-store");
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return formatValidationError(res, parsed.error);
    }

    if (typeof reserveResetTokenAttempt === "function") {
      if (!reserveResetTokenAttempt(req, res)) {
        return;
      }
    }

    try {
      const result = await resetPasswordWithToken(parsed.data, { prisma });
      if (typeof releaseResetTokenAttempt === "function") {
        releaseResetTokenAttempt(req, { failed: false });
      }

      if (req.auth?.user?.id && req.auth.user.id === result.userId) {
        res.clearCookie(authConfig.sessionCookieName, getClearSessionCookieOptions(authConfig));
        res.clearCookie(authConfig.csrfCookieName, getClearSessionCookieOptions(authConfig));
      }

      console.info(`[Auth] Password reset succeeded for user ${result.userId}`);
      return res.status(200).json({
        message: "Password reset successfully. Please sign in with your new password.",
        requiresLogin: true
      });
    } catch (error) {
      const isInvalidToken =
        error instanceof AuthError && error.code === "INVALID_OR_EXPIRED_TOKEN";
      if (typeof releaseResetTokenAttempt === "function") {
        releaseResetTokenAttempt(req, { failed: isInvalidToken });
      }

      if (error instanceof AuthError) {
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
  }

  return {
    getCsrf,
    register,
    login,
    me,
    logout,
    changePasswordHandler,
    resendVerification,
    verifyEmail,
    forgotPassword,
    resetPassword
  };
}
