import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { validateEnv } from "../src/config/env.js";
import { validateEmailConfig } from "../src/config/email.js";
import { createEmailService } from "../src/services/email.service.js";
import { createApp } from "../src/app.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";

function validProdEnv(overrides = {}) {
  return {
    NODE_ENV: "production",
    APP_ORIGIN: "https://expense-tracker-demo.onrender.com",
    DATABASE_URL: "postgresql://user:pass@ep-pooler.neon.tech/neondb?sslmode=require",
    DIRECT_URL: "postgresql://user:pass@ep-direct.neon.tech/neondb?sslmode=require",
    CSRF_SECRET: "a".repeat(64),
    COOKIE_SECURE: "true",
    EMAIL_PROVIDER: "brevo",
    BREVO_API_KEY: "xkeysib-test-placeholder-key",
    BREVO_FROM_NAME: "Personal Expense Tracker",
    BREVO_FROM_EMAIL: "no-reply@example.com",
    ...overrides
  };
}

describe("Phase 22.1 Production Configuration & Brevo Email Provider", () => {
  afterEach(() => {
    resetRateLimiters();
  });

  it("validates production environment variables, Render defaults, and fail-fast rejections", () => {
    const prod = validateEnv(validProdEnv());
    assert.equal(prod.nodeEnv, "production");
    assert.equal(prod.host, "0.0.0.0");
    assert.equal(prod.port, 10000);
    assert.equal(prod.trustProxy, 1);
    assert.equal(prod.cookieSecure, true);
    assert.equal(prod.sessionCookieName, "__Host-expense_tracker_session");
    assert.equal(prod.emailConfig.emailProvider, "brevo");

    assert.throws(() => validateEnv(validProdEnv({ APP_ORIGIN: "" })), /APP_ORIGIN/);
    assert.throws(
      () => validateEnv(validProdEnv({ APP_ORIGIN: "http://expense-tracker.onrender.com" })),
      /HTTPS/
    );
    assert.throws(
      () => validateEnv(validProdEnv({ APP_ORIGIN: "https://user:pass@expense.onrender.com" })),
      /credentials/
    );
    assert.throws(
      () => validateEnv(validProdEnv({ APP_ORIGIN: "https://expense.onrender.com/subpath" })),
      /bare origin/
    );
    assert.throws(() => validateEnv(validProdEnv({ DATABASE_URL: "" })), /DATABASE_URL/);
    assert.throws(() => validateEnv(validProdEnv({ DIRECT_URL: "mysql://bad" })), /DIRECT_URL/);
    assert.throws(() => validateEnv(validProdEnv({ CSRF_SECRET: "short" })), /CSRF_SECRET/);
    assert.throws(() => validateEnv(validProdEnv({ COOKIE_SECURE: "false" })), /COOKIE_SECURE/);
    assert.throws(() => validateEnv(validProdEnv({ TRUST_PROXY: "true" })), /TRUST_PROXY/);
    assert.throws(() => validateEnv(validProdEnv({ TRUST_PROXY: "9" })), /TRUST_PROXY/);
    assert.throws(() => validateEnv(validProdEnv({ EMAIL_PROVIDER: "smtp" })), /EMAIL_PROVIDER/);
    assert.throws(
      () => validateEnv(validProdEnv({ EMAIL_PROVIDER: "sendgrid" })),
      /EMAIL_PROVIDER/
    );
    assert.throws(() => validateEnv(validProdEnv({ BREVO_API_KEY: "" })), /BREVO_API_KEY/);
    assert.throws(() => validateEnv(validProdEnv({ BREVO_FROM_EMAIL: "bad" })), /BREVO_FROM_EMAIL/);
    assert.throws(
      () => validateEmailConfig({ NODE_ENV: "production", EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "k", BREVO_FROM_EMAIL: "a@b.com", BREVO_API_URL: "http://api.brevo.com/v3/smtp/email" }),
      /HTTPS/
    );

    // Local SMTP works without Brevo credentials
    const devEmail = validateEmailConfig({ NODE_ENV: "development", EMAIL_PROVIDER: "smtp" });
    assert.equal(devEmail.emailProvider, "smtp");
    assert.equal(devEmail.smtpPort, 1025);
  });

  it("sends verification and reset emails via Brevo HTTPS API with escaped HTML and zero duplicate retries", async () => {
    const emailConfig = validateEmailConfig(validProdEnv());
    const requests = [];

    const mockFetch = async (url, init) => {
      requests.push({ url, init });
      return {
        ok: true,
        status: 201,
        async json() {
          return { messageId: "<brevo-msg-1@brevo.com>" };
        }
      };
    };

    const service = createEmailService({ emailConfig, fetchFn: mockFetch });

    const verifyRes = await service.sendVerificationEmail({
      toEmail: "alice@example.com",
      fullName: "Alice <script>alert(1)</script>",
      verificationUrl: "https://expense-tracker-demo.onrender.com/verify-email#token=SECRET_V_TOKEN",
      expiresInHours: 24
    });
    assert.equal(verifyRes.delivered, true);
    assert.equal(verifyRes.messageId, "<brevo-msg-1@brevo.com>");
    assert.equal(requests.length, 1);

    const req1 = requests[0];
    assert.equal(req1.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(req1.init.method, "POST");
    assert.equal(req1.init.headers["api-key"], "xkeysib-test-placeholder-key");
    const body1 = JSON.parse(req1.init.body);
    assert.deepEqual(body1.sender, {
      name: "Personal Expense Tracker",
      email: "no-reply@example.com"
    });
    assert.deepEqual(body1.to, [{ email: "alice@example.com", name: "Alice <script>alert(1)</script>" }]);
    assert.equal(body1.subject, "Verify your Personal Expense Tracker account");
    assert.ok(body1.textContent.includes("https://expense-tracker-demo.onrender.com/verify-email#token=SECRET_V_TOKEN"));
    assert.equal(body1.htmlContent.includes("<script>"), false);

    const resetRes = await service.sendPasswordResetEmail({
      toEmail: "alice@example.com",
      fullName: "Alice",
      resetUrl: "https://expense-tracker-demo.onrender.com/reset-password#token=SECRET_R_TOKEN",
      expiresInMinutes: 30
    });
    assert.equal(resetRes.delivered, true);
    const body2 = JSON.parse(requests[1].init.body);
    assert.equal(body2.subject, "Reset your Personal Expense Tracker password");
    assert.ok(body2.textContent.includes("https://expense-tracker-demo.onrender.com/reset-password#token=SECRET_R_TOKEN"));
  });

  it("handles Brevo auth, rate-limit, quota, 5xx, network, timeout, and malformed responses without leaking secrets or retrying", async () => {
    const emailConfig = validateEmailConfig(validProdEnv());
    const scenarios = [
      { name: "auth", impl: async () => ({ ok: false, status: 401 }), expected: "BREVO_AUTH_FAILED" },
      { name: "invalid", impl: async () => ({ ok: false, status: 400 }), expected: "BREVO_INVALID_REQUEST" },
      { name: "quota", impl: async () => ({ ok: false, status: 402 }), expected: "BREVO_QUOTA_EXCEEDED" },
      { name: "rate", impl: async () => ({ ok: false, status: 429 }), expected: "BREVO_RATE_LIMITED" },
      { name: "server", impl: async () => ({ ok: false, status: 503 }), expected: "BREVO_SERVER_ERROR" },
      {
        name: "badjson",
        impl: async () => ({
          ok: true,
          status: 201,
          async json() {
            throw new Error("Invalid JSON");
          }
        }),
        expected: "BREVO_INVALID_RESPONSE"
      },
      {
        name: "network",
        impl: async () => {
          throw new Error("ECONNRESET");
        },
        expected: "BREVO_NETWORK_ERROR"
      },
      {
        name: "timeout",
        impl: async () => {
          const err = new Error("Aborted");
          err.name = "AbortError";
          throw err;
        },
        expected: "BREVO_TIMEOUT"
      }
    ];

    for (const s of scenarios) {
      let calls = 0;
      const service = createEmailService({
        emailConfig,
        fetchFn: async () => {
          calls += 1;
          return s.impl();
        }
      });
      const res = await service.sendVerificationEmail({
        toEmail: "bob@example.com",
        fullName: "Bob",
        verificationUrl: "https://expense-tracker-demo.onrender.com/verify-email#token=TOK123"
      });
      assert.equal(res.delivered, false, `Expected failure for ${s.name}`);
      assert.equal(res.errorCode, s.expected, `Wrong errorCode for ${s.name}`);
      assert.equal(calls, 1, `Must not auto-retry Brevo call on ${s.name}`);
    }
  });

  it("enforces production reverse-proxy hop extraction, __Host- secure cookies, and liveness/readiness separation", async () => {
    const prodApp = createApp({
      readinessChecker: async () => false,
      trustProxy: 1,
      authConfig: {
        nodeEnv: "production",
        appOrigin: "https://expense-tracker-demo.onrender.com",
        cookieSecure: true,
        sessionCookieName: "__Host-expense_tracker_session",
        csrfCookieName: "__Host-expense_tracker_csrf",
        sessionTtlHours: 24,
        sessionTtlMs: 24 * 60 * 60 * 1000,
        csrfSecret: crypto.randomBytes(32).toString("hex"),
        trustProxy: 1,
        businessTimezone: "Asia/Kolkata",
        rateLimits: {
          csrfMax: 2,
          csrfWindowMs: 60000,
          registerMax: 5,
          registerWindowMs: 60000,
          loginIpMax: 10,
          loginIpWindowMs: 60000,
          loginAccountMax: 5,
          loginAccountWindowMs: 60000
        }
      },
      emailService: {
        async sendVerificationEmail() {
          return { delivered: true, messageId: "m1", correlationId: "c1" };
        },
        async sendPasswordResetEmail() {
          return { delivered: true, messageId: "m2", correlationId: "c2" };
        }
      }
    });

    // Health remains 200 even when readinessChecker returns false (503)
    assert.equal((await request(prodApp).get("/api/health")).status, 200);
    assert.equal((await request(prodApp).get("/api/ready")).status, 503);

    // Secure __Host- CSRF cookie issued when behind TLS-terminating proxy (X-Forwarded-Proto: https)
    const csrfRes = await request(prodApp)
      .get("/api/auth/csrf")
      .set("X-Forwarded-Proto", "https")
      .set("X-Forwarded-For", "198.51.100.99, 203.0.113.10");
    assert.equal(csrfRes.status, 200);
    assert.equal(csrfRes.headers["cache-control"], "no-store");
    const cookieHeader = (csrfRes.headers["set-cookie"] || []).join("; ");
    assert.ok(cookieHeader.includes("__Host-expense_tracker_csrf="));
    assert.ok(cookieHeader.includes("Secure"));
    assert.ok(cookieHeader.includes("HttpOnly"));

    // Spoofing left-hand X-Forwarded-For IP cannot bypass 1-hop proxy rate limit for 203.0.113.10
    await request(prodApp)
      .get("/api/auth/csrf")
      .set("X-Forwarded-Proto", "https")
      .set("X-Forwarded-For", "198.51.100.100, 203.0.113.10");

    const rateLimited = await request(prodApp)
      .get("/api/auth/csrf")
      .set("X-Forwarded-Proto", "https")
      .set("X-Forwarded-For", "198.51.100.101, 203.0.113.10");
    assert.equal(rateLimited.status, 429);
  });
});
