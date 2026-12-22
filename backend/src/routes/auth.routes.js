import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { createCsrfMiddleware } from "../middleware/csrf.middleware.js";
import { createAuthRateLimiters } from "../middleware/rate-limit.middleware.js";
import { createAuthController } from "../controllers/auth.controller.js";

export function createAuthRouter({ prisma, authConfig, emailService }) {
  const router = Router();
  const { attachSession, requireAuth } = createAuthMiddleware({ prisma, authConfig });
  const { issueCsrfToken, verifyCsrf } = createCsrfMiddleware({ authConfig });
  const {
    limitCsrf,
    limitRegister,
    checkLoginLimits,
    recordFailedLogin,
    checkPasswordChangeLimits,
    recordFailedPasswordChange,
    reservePasswordChangeAttempt,
    releasePasswordChangeAttempt,
    reserveResendVerification,
    reserveForgotPassword,
    reserveVerifyTokenAttempt,
    releaseVerifyTokenAttempt,
    reserveResetTokenAttempt,
    releaseResetTokenAttempt
  } = createAuthRateLimiters(authConfig.rateLimits);

  const controller = createAuthController({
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
  });

  router.get("/csrf", limitCsrf, attachSession, controller.getCsrf);
  router.post("/register", limitRegister, verifyCsrf, controller.register);
  router.post("/resend-verification", verifyCsrf, controller.resendVerification);
  router.post("/verify-email", verifyCsrf, controller.verifyEmail);
  router.post("/forgot-password", verifyCsrf, controller.forgotPassword);
  router.post("/reset-password", attachSession, verifyCsrf, controller.resetPassword);
  router.post("/login", checkLoginLimits, verifyCsrf, controller.login);
  router.get("/me", requireAuth, controller.me);
  router.post("/logout", attachSession, verifyCsrf, controller.logout);
  router.post(
    "/change-password",
    requireAuth,
    verifyCsrf,
    checkPasswordChangeLimits,
    controller.changePasswordHandler
  );

  return router;
}
