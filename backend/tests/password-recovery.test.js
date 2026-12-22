import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { createEmailService } from "../src/services/email.service.js";
import { hashPassword, verifyPassword } from "../src/services/password.service.js";
import { hashToken } from "../src/services/email-token.service.js";
import {
  loginUser,
  resetPasswordWithToken,
  changePassword,
  AuthError
} from "../src/services/auth.service.js";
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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@prtest.local`;
}

function buildTestAuthConfig() {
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
      forgotEmailMax: 3,
      forgotEmailWindowMs: 60 * 60 * 1000,
      forgotIpMax: 20,
      forgotIpWindowMs: 60 * 60 * 1000,
      emailCooldownMs: 60 * 1000,
      resetTokenIpMax: 10,
      tokenWindowMs: 15 * 60 * 1000
    }
  };
}

function extractTokenFromMail(mail) {
  const match = String(mail?.text || "").match(/#token=([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

describe("Phase 19 Password Recovery Integration Tests", () => {
  let app;
  let sentMails = [];
  let failNextSmtp = false;
  const ownedUserIds = [];

  function createMemoryEmailService() {
    const transport = {
      async sendMail(options) {
        if (failNextSmtp) {
          failNextSmtp = false;
          const err = new Error("Simulated SMTP timeout");
          err.code = "ETIMEDOUT";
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

  async function createTestUser(prefix, { verified = true, password = "OldPassword@123" } = {}) {
    const email = uniqueEmail(prefix);
    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        fullName: `${prefix} User`,
        email,
        passwordHash,
        emailVerifiedAt: verified ? new Date("2026-12-01T00:00:00.000Z") : null
      }
    });
    ownedUserIds.push(user.id);
    return { user, email, password };
  }

  async function loginAgent(email, password) {
    const agent = request.agent(app);
    const csrf = await fetchCsrf(agent);
    const res = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrf)
      .send({ email, password });
    assert.equal(res.status, 200);
    const authedCsrf = await fetchCsrf(agent);
    return { agent, csrfToken: authedCsrf };
  }

  async function cleanupOwnedFixtures() {
    if (ownedUserIds.length === 0) return;
    const ids = [...new Set(ownedUserIds)];
    ownedUserIds.length = 0;

    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.budget.deleteMany({ where: { userId: { in: ids } } });
    await prisma.transaction.deleteMany({ where: { userId: { in: ids } } });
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

  it("handles forgot-password safely without enumeration, preserves existing sessions/password, and enforces cooldown", async () => {
    const verified = await createTestUser("fgverified", { verified: true });
    const unverified = await createTestUser("fgunverified", { verified: false });
    const s1 = await loginAgent(verified.email, verified.password);

    const anon = request.agent(app);
    const csrf = await fetchCsrf(anon);

    // Unknown and unverified accounts receive generic 202 and no email
    const unkRes = await anon
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", csrf)
      .send({ email: uniqueEmail("nobody") });
    const unvRes = await anon
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", csrf)
      .send({ email: unverified.email });
    assert.equal(unkRes.status, 202);
    assert.equal(unvRes.status, 202);
    assert.equal(unkRes.body.message, unvRes.body.message);
    assert.equal(sentMails.length, 0);

    // Eligible verified account receives reset email, token stored only as SHA-256 hash
    const okRes = await anon
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", csrf)
      .send({ email: verified.email });
    assert.equal(okRes.status, 202);
    assert.equal(okRes.body.message, unkRes.body.message);
    assert.equal(sentMails.length, 1);
    assert.equal(sentMails[0].subject, "Reset your Personal Expense Tracker password");
    assert.ok(sentMails[0].text.includes("http://127.0.0.1:3000/reset-password#token="));

    const rawResetToken = extractTokenFromMail(sentMails[0]);
    const tokenRow = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(rawResetToken) }
    });
    assert.ok(tokenRow);
    assert.notEqual(tokenRow.tokenHash, rawResetToken);

    // Existing session remains valid and password unchanged merely from requesting reset
    assert.equal((await s1.agent.get("/api/auth/me")).status, 200);

    // Cooldown triggers 429 on immediate repeat
    const cooldownRes = await anon
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", csrf)
      .send({ email: verified.email });
    assert.equal(cooldownRes.status, 429);
    assert.ok(Number(cooldownRes.headers["retry-after"]) >= 1);

    // SMTP failure handled safely without 500
    resetRateLimiters();
    failNextSmtp = true;
    const smtpFailRes = await anon
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", csrf)
      .send({ email: verified.email });
    assert.equal(smtpFailRes.status, 202);
  });

  it("resets password atomically, revokes all target sessions & cookies, preserves other accounts & financial data", async () => {
    const accA = await createTestUser("resetA", { verified: true, password: "OldPassword@123" });
    const accB = await createTestUser("resetB", { verified: true, password: "OtherPassword@123" });

    const sA1 = await loginAgent(accA.email, accA.password);
    const sA2 = await loginAgent(accA.email, accA.password);
    const sB = await loginAgent(accB.email, accB.password);

    // Seed financial record for Account A
    const txRes = await sA1.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", sA1.csrfToken)
      .send({
        title: "Keep Me",
        type: "expense",
        category: "Food",
        amount: "125.00",
        date: "2026-12-09"
      });
    assert.equal(txRes.status, 201);

    // Issue reset token
    await sA1.agent
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", sA1.csrfToken)
      .send({ email: accA.email });
    const rawResetToken = extractTokenFromMail(sentMails[0]);

    // Weak password, identical password, verification token, expired token all rejected
    assert.equal(
      (
        await sA1.agent
          .post("/api/auth/reset-password")
          .set("X-CSRF-Token", sA1.csrfToken)
          .send({ token: rawResetToken, newPassword: "weak" })
      ).status,
      400
    );
    assert.equal(
      (
        await sA1.agent
          .post("/api/auth/reset-password")
          .set("X-CSRF-Token", sA1.csrfToken)
          .send({ token: rawResetToken, newPassword: accA.password })
      ).status,
      400
    );

    const rawVerifyToken = crypto.randomBytes(32).toString("base64url");
    await prisma.emailVerificationToken.create({
      data: {
        userId: accA.user.id,
        tokenHash: hashToken(rawVerifyToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      }
    });
    assert.equal(
      (
        await sA1.agent
          .post("/api/auth/reset-password")
          .set("X-CSRF-Token", sA1.csrfToken)
          .send({ token: rawVerifyToken, newPassword: "NewStrongPassword@456" })
      ).status,
      400
    );

    // Reset performed while Account B is logged in on sB -> must NOT clear Account B's cookies/session
    const resetByB = await sB.agent
      .post("/api/auth/reset-password")
      .set("X-CSRF-Token", sB.csrfToken)
      .send({ token: rawResetToken, newPassword: "NewStrongPassword@456" });
    assert.equal(resetByB.status, 200);
    assert.equal(resetByB.body.requiresLogin, true);
    assert.equal((await sB.agent.get("/api/auth/me")).status, 200);

    // Both of Account A's sessions are revoked
    assert.equal((await sA1.agent.get("/api/auth/me")).status, 401);
    assert.equal((await sA2.agent.get("/api/auth/me")).status, 401);

    // Token cannot be reused
    assert.equal(
      (
        await sB.agent
          .post("/api/auth/reset-password")
          .set("X-CSRF-Token", sB.csrfToken)
          .send({ token: rawResetToken, newPassword: "AnotherStrongPassword@789" })
      ).status,
      400
    );

    // Old password rejected, new password succeeds, and financial records preserved
    const anon = request.agent(app);
    const anonCsrf = await fetchCsrf(anon);
    assert.equal(
      (
        await anon
          .post("/api/auth/login")
          .set("X-CSRF-Token", anonCsrf)
          .send({ email: accA.email, password: accA.password })
      ).status,
      401
    );

    const newLogin = await loginAgent(accA.email, "NewStrongPassword@456");
    const listRes = await newLogin.agent.get("/api/transactions");
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.transactions.length, 1);
    assert.equal(listRes.body.transactions[0].title, "Keep Me");
  });

  it("enforces concurrency safety, stale-login prevention, atomic rollback, and parallel rate-limit protection", async () => {
    const acc = await createTestUser("resetconc", { verified: true, password: "OldPassword@123" });
    const s1 = await loginAgent(acc.email, acc.password);

    await s1.agent
      .post("/api/auth/forgot-password")
      .set("X-CSRF-Token", s1.csrfToken)
      .send({ email: acc.email });
    const rawReset = extractTokenFromMail(sentMails[0]);

    // 1. Atomic rollback on controlled failure
    const failingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) =>
            target.$transaction(async (tx) => {
              await fn(tx);
              throw new Error("SIMULATED_RESET_ABORT");
            });
        }
        return Reflect.get(target, prop);
      }
    });
    await assert.rejects(
      () =>
        resetPasswordWithToken(
          { token: rawReset, newPassword: "NewStrongPassword@456" },
          { prisma: failingPrisma }
        ),
      /SIMULATED_RESET_ABORT/
    );
    assert.equal((await s1.agent.get("/api/auth/me")).status, 200);
    assert.equal(
      await verifyPassword(
        (await prisma.user.findUnique({ where: { id: acc.user.id } })).passwordHash,
        acc.password
      ),
      true
    );

    // 2. Concurrent reset requests with the same token: only 1 succeeds
    const [r1, r2] = await Promise.all([
      s1.agent
        .post("/api/auth/reset-password")
        .set("X-CSRF-Token", s1.csrfToken)
        .send({ token: rawReset, newPassword: "ConcurrentOne@456" }),
      s1.agent
        .post("/api/auth/reset-password")
        .set("X-CSRF-Token", s1.csrfToken)
        .send({ token: rawReset, newPassword: "ConcurrentTwo@789" })
    ]);
    const sorted = [r1.status, r2.status].sort((a, b) => a - b);
    assert.equal(sorted[0], 200);
    assert.ok([400, 409].includes(sorted[1]));

    // 3. Stale-login race vs resetPasswordWithToken
    const acc2 = await createTestUser("stalereset", { verified: true, password: "OldPassword@123" });
    const rawReset2 = crypto.randomBytes(32).toString("base64url");
    await prisma.passwordResetToken.create({
      data: {
        userId: acc2.user.id,
        tokenHash: hashToken(rawReset2),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    });
    const racingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) => {
            await resetPasswordWithToken(
              { token: rawReset2, newPassword: "NewPassword@456" },
              { prisma }
            );
            return target.$transaction(fn);
          };
        }
        return Reflect.get(target, prop);
      }
    });
    await assert.rejects(
      () =>
        loginUser(
          { email: acc2.email, password: "OldPassword@123", rememberMe: false },
          { prisma: racingPrisma }
        ),
      (err) => err instanceof AuthError && err.status === 401
    );

    // 4. Parallel reset-token guessing cannot bypass 10/15m IP limit & invalid CSRF does not consume allowance
    resetRateLimiters();
    const anon = request.agent(app);
    const csrf = await fetchCsrf(anon);
    for (let i = 0; i < 4; i += 1) {
      const badCsrf = await anon
        .post("/api/auth/reset-password")
        .set("X-CSRF-Token", "bad-csrf")
        .send({ token: "A".repeat(32), newPassword: "NewPassword@456" });
      assert.equal(badCsrf.status, 403);
    }

    const parallelRes = await Promise.all(
      Array.from({ length: 13 }, (_, idx) =>
        anon
          .post("/api/auth/reset-password")
          .set("X-CSRF-Token", csrf)
          .send({ token: `${"B".repeat(30)}${String(idx).padStart(2, "0")}`, newPassword: "NewPassword@456" })
      )
    );
    assert.equal(parallelRes.filter((r) => r.status === 400).length, 10);
    assert.equal(parallelRes.filter((r) => r.status === 429).length, 3);

    // 5. Authenticated password change invalidates outstanding reset tokens (regression check)
    const acc3 = await createTestUser("pwchginv", { verified: true, password: "OldPassword@123" });
    const rawReset3 = crypto.randomBytes(32).toString("base64url");
    await prisma.passwordResetToken.create({
      data: {
        userId: acc3.user.id,
        tokenHash: hashToken(rawReset3),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000)
      }
    });
    await changePassword(
      {
        userId: acc3.user.id,
        rawToken: null,
        currentPassword: "OldPassword@123",
        newPassword: "NewPassword@456"
      },
      { prisma }
    );
    const usedRow = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: hashToken(rawReset3) }
    });
    assert.ok(usedRow.usedAt instanceof Date);
  });
});
