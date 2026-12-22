import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { createEmailService } from "../src/services/email.service.js";
import { hashToken } from "../src/services/email-token.service.js";
import { verifyEmailWithToken, AuthError } from "../src/services/auth.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";

loadEnvFile();

const testDbUrl = process.env.TEST_DATABASE_URL;
assert.ok(testDbUrl, "TEST_DATABASE_URL must be configured in backend/.env");

const parsedUrl = new URL(testDbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
const dbRole = decodeURIComponent(parsedUrl.username);
assert.equal(dbName, "expense_tracker_test", `Refusing to run against "${dbName}"`);
assert.equal(dbRole, "expense_tracker_test_user", `Unexpected role "${dbRole}"`);

const prisma = new PrismaClient({
  datasources: { db: { url: testDbUrl } }
});

const SUITE_RUN_ID = crypto.randomUUID().slice(0, 8);
const TEST_CSRF_SECRET = crypto.randomBytes(32).toString("hex");

function uniqueEmail(prefix) {
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@evtest.local`;
}

function buildTestAuthConfig(rateOverrides = {}) {
  return {
    nodeEnv: "test",
    appOrigin: "http://127.0.0.1:3000",
    cookieSecure: false,
    sessionCookieName: "expense_tracker_session",
    csrfCookieName: "expense_tracker_csrf",
    sessionTtlHours: 24,
    sessionTtlMs: 24 * 60 * 60 * 1000,
    csrfSecret: TEST_CSRF_SECRET,
    rateLimits: {
      csrfMax: 1000,
      csrfWindowMs: 60000,
      registerMax: 1000,
      registerWindowMs: 60000,
      loginIpMax: 1000,
      loginIpWindowMs: 60000,
      loginAccountMax: 1000,
      loginAccountWindowMs: 60000,
      resendEmailMax: 3,
      resendEmailWindowMs: 60 * 60 * 1000,
      resendIpMax: 20,
      resendIpWindowMs: 60 * 60 * 1000,
      emailCooldownMs: 60 * 1000,
      verifyTokenIpMax: 10,
      tokenWindowMs: 15 * 60 * 1000,
      ...rateOverrides
    }
  };
}

function extractTokenFromMail(mail) {
  const match = String(mail?.text || "").match(/#token=([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

describe("Phase 19 Email Verification Integration Tests", () => {
  let app;
  let sentMails = [];
  let failNextSmtp = false;
  const ownedEmails = [];

  function trackEmail(email) {
    ownedEmails.push(email.trim().toLowerCase());
    return email;
  }

  function createMemoryEmailService() {
    const transport = {
      async sendMail(options) {
        if (failNextSmtp) {
          failNextSmtp = false;
          const err = new Error("Simulated SMTP connection refused");
          err.code = "ECONNREFUSED";
          throw err;
        }
        sentMails.push(options);
        return { messageId: `<${crypto.randomUUID()}@test.local>` };
      }
    };
    return createEmailService({
      emailConfig: {
        nodeEnv: "test",
        smtpHost: "127.0.0.1",
        smtpPort: 1025,
        smtpSecure: false,
        smtpUser: "",
        smtpPass: "",
        smtpFromName: "Personal Expense Tracker",
        smtpFromEmail: "no-reply@expense-tracker.local",
        connectionTimeoutMs: 5000,
        greetingTimeoutMs: 5000,
        socketTimeoutMs: 10000
      },
      transport
    });
  }

  async function fetchCsrf(agent) {
    const res = await agent.get("/api/auth/csrf");
    assert.equal(res.status, 200);
    return res.body.csrfToken;
  }

  async function cleanupOwnedFixtures() {
    if (ownedEmails.length === 0) return;
    const emails = [...new Set(ownedEmails)];
    ownedEmails.length = 0;

    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true }
    });
    const ids = users.map((u) => u.id);
    if (ids.length === 0) return;

    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  before(async () => {
    await prisma.$connect();
    app = createApp({
      prisma,
      authConfig: buildTestAuthConfig(),
      emailService: createMemoryEmailService()
    });
  });

  afterEach(async () => {
    sentMails = [];
    failNextSmtp = false;
    resetRateLimiters();
    await cleanupOwnedFixtures();
  });

  after(async () => {
    await cleanupOwnedFixtures();
    await prisma.$disconnect();
  });

  it("registers unverified user with hashed token, sends trusted link, preserves duplicates, and handles SMTP failure", async () => {
    const email = trackEmail(uniqueEmail("regverify"));
    const agent = request.agent(app);
    const csrf = await fetchCsrf(agent);

    const regRes = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({
        fullName: "Verify <script>User</script>",
        email: `  ${email.toUpperCase()} `,
        password: "ValidPassword@123"
      });
    assert.equal(regRes.status, 202);
    assert.equal(
      regRes.body.message,
      "If your registration can be completed, please check your email for verification instructions."
    );
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].subject, "Verify your Personal Expense Tracker account");
    assert.ok(sentMails[0].text.includes("http://127.0.0.1:3000/verify-email#token="));
    assert.equal(sentMails[0].html.includes("<script>"), false);

    const rawToken = extractTokenFromMail(sentMails[0]);
    assert.ok(rawToken && rawToken.length >= 32);

    const userRow = await prisma.user.findUnique({ where: { email } });
    assert.equal(userRow.emailVerifiedAt, null);

    const tokenRow = await prisma.emailVerificationToken.findUnique({
      where: { tokenHash: hashToken(rawToken) }
    });
    assert.ok(tokenRow);
    assert.notEqual(tokenRow.tokenHash, rawToken);

    // Duplicate registration returns same 202 and does NOT replace password or send another mail
    const dupRes = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({
        fullName: "Attacker Name",
        email,
        password: "DifferentPassword@999"
      });
    assert.equal(dupRes.status, 202);
    assert.equal(dupRes.body.message, regRes.body.message);
    assert.equal(sentMails.length, 1);

    // Unverified login with correct password -> 403 EMAIL_NOT_VERIFIED; wrong password -> 401
    const wrongLogin = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrf)
      .send({ email, password: "WrongPassword@999" });
    assert.equal(wrongLogin.status, 401);

    const unverifiedLogin = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrf)
      .send({ email, password: "ValidPassword@123" });
    assert.equal(unverifiedLogin.status, 403);
    assert.equal(unverifiedLogin.body.error.code, "EMAIL_NOT_VERIFIED");

    // SMTP failure during registration still creates recoverable unverified account
    const smtpFailEmail = trackEmail(uniqueEmail("smtpfail"));
    failNextSmtp = true;
    const failRegRes = await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({
        fullName: "Recoverable User",
        email: smtpFailEmail,
        password: "ValidPassword@123"
      });
    assert.equal(failRegRes.status, 202);
    const recoverableUser = await prisma.user.findUnique({ where: { email: smtpFailEmail } });
    assert.ok(recoverableUser);
  });

  it("verifies email atomically, blocks reuse/expired/reset tokens, prevents concurrent double use, and rolls back cleanly", async () => {
    const email = trackEmail(uniqueEmail("verifyflow"));
    const agent = request.agent(app);
    const csrf = await fetchCsrf(agent);

    await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({ fullName: "Flow User", email, password: "ValidPassword@123" });
    const rawToken = extractTokenFromMail(sentMails[0]);
    const user = await prisma.user.findUnique({ where: { email } });

    // Password reset token cannot verify email
    const rawReset = crypto.randomBytes(32).toString("base64url");
    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawReset),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    });
    const wrongTypeRes = await agent
      .post("/api/auth/verify-email")
      .set("X-CSRF-Token", csrf)
      .send({ token: rawReset });
    assert.equal(wrongTypeRes.status, 400);
    assert.equal(wrongTypeRes.body.error.code, "INVALID_OR_EXPIRED_TOKEN");

    // Expired token rejected
    const rawExpired = crypto.randomBytes(32).toString("base64url");
    await prisma.emailVerificationToken.create({
      data: {
        userId: user.id,
        tokenHash: hashToken(rawExpired),
        createdAt: new Date(Date.now() - 10000),
        expiresAt: new Date(Date.now() - 1000)
      }
    });
    const expiredRes = await agent
      .post("/api/auth/verify-email")
      .set("X-CSRF-Token", csrf)
      .send({ token: rawExpired });
    assert.equal(expiredRes.status, 400);

    // Transaction rollback preserves unverified state
    const failingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) =>
            target.$transaction(async (tx) => {
              await fn(tx);
              throw new Error("SIMULATED_VERIFY_ABORT");
            });
        }
        return Reflect.get(target, prop);
      }
    });
    await assert.rejects(
      () => verifyEmailWithToken({ token: rawToken }, { prisma: failingPrisma }),
      /SIMULATED_VERIFY_ABORT/
    );
    assert.equal((await prisma.user.findUnique({ where: { id: user.id } })).emailVerifiedAt, null);

    // Concurrent verification requests: exactly 1 succeeds (200), other fails (400)
    const [v1, v2] = await Promise.all([
      agent.post("/api/auth/verify-email").set("X-CSRF-Token", csrf).send({ token: rawToken }),
      agent.post("/api/auth/verify-email").set("X-CSRF-Token", csrf).send({ token: rawToken })
    ]);
    const sorted = [v1.status, v2.status].sort((a, b) => a - b);
    assert.deepEqual(sorted, [200, 400]);

    // Does NOT create a session
    assert.equal((await agent.get("/api/auth/me")).status, 401);

    // Consumed token cannot be reused
    const reuseRes = await agent
      .post("/api/auth/verify-email")
      .set("X-CSRF-Token", csrf)
      .send({ token: rawToken });
    assert.equal(reuseRes.status, 400);

    // Verified user can now sign in
    const loginRes = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrf)
      .send({ email, password: "ValidPassword@123" });
    assert.equal(loginRes.status, 200);
  });

  it("resends verification safely, invalidates old tokens, hides verified/unknown status, and enforces rate limits & CSRF", async () => {
    const email = trackEmail(uniqueEmail("resend"));
    const agent = request.agent(app);
    const csrf = await fetchCsrf(agent);

    await agent
      .post("/api/auth/register")
      .set("X-CSRF-Token", csrf)
      .send({ fullName: "Resend User", email, password: "ValidPassword@123" });
    const firstToken = extractTokenFromMail(sentMails[0]);

    // Unknown field / missing CSRF rejected
    const badCsrf = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", "bad-csrf")
      .send({ email });
    assert.equal(badCsrf.status, 403);

    const extraField = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", csrf)
      .send({ email, extra: true });
    assert.equal(extraField.status, 400);

    // Resend generates replacement token and invalidates first token
    const resendRes = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", csrf)
      .send({ email });
    assert.equal(resendRes.status, 202);
    assert.equal(sentMails.length, 2);
    const secondToken = extractTokenFromMail(sentMails[1]);
    assert.notEqual(secondToken, firstToken);

    // Cooldown triggers 429 on immediate second resend for same email
    const cooldownRes = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", csrf)
      .send({ email });
    assert.equal(cooldownRes.status, 429);
    assert.ok(Number(cooldownRes.headers["retry-after"]) >= 1);

    // First token is now invalid; second token succeeds
    const oldRes = await agent
      .post("/api/auth/verify-email")
      .set("X-CSRF-Token", csrf)
      .send({ token: firstToken });
    assert.equal(oldRes.status, 400);

    const newRes = await agent
      .post("/api/auth/verify-email")
      .set("X-CSRF-Token", csrf)
      .send({ token: secondToken });
    assert.equal(newRes.status, 200);

    // Unknown email & already-verified email both return generic 202 without sending email
    resetRateLimiters();
    const mailCountBefore = sentMails.length;
    const verifiedResend = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", csrf)
      .send({ email });
    const unknownResend = await agent
      .post("/api/auth/resend-verification")
      .set("X-CSRF-Token", csrf)
      .send({ email: uniqueEmail("nonexistent") });
    assert.equal(verifiedResend.status, 202);
    assert.equal(unknownResend.status, 202);
    assert.equal(verifiedResend.body.message, unknownResend.body.message);
    assert.equal(sentMails.length, mailCountBefore);
  });
});
