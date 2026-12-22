import crypto from "node:crypto";
import { getEnvConfig } from "./env.js";

let fallbackTestCsrfSecret = null;

/**
 * Return validated authentication configuration.
 */
export function getAuthConfig() {
  const env = getEnvConfig();
  let csrfSecret = env.csrfSecret;

  if (!csrfSecret) {
    if (env.nodeEnv === "production") {
      throw new Error("CSRF_SECRET must be configured in production.");
    }
    if (!fallbackTestCsrfSecret) {
      fallbackTestCsrfSecret = crypto.randomBytes(32).toString("hex");
    }
    csrfSecret = fallbackTestCsrfSecret;
  }

  return {
    nodeEnv: env.nodeEnv,
    appOrigin: env.appOrigin,
    cookieSecure: env.cookieSecure,
    sessionCookieName: env.sessionCookieName,
    csrfCookieName: env.cookieSecure ? "__Host-expense_tracker_csrf" : "expense_tracker_csrf",
    sessionTtlHours: env.sessionTtlHours,
    sessionTtlMs: env.sessionTtlMs,
    csrfSecret,
    trustProxy: env.trustProxy,
    businessTimezone: env.businessTimezone,
    rateLimits: env.rateLimits
  };
}
