import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword, verifyPassword } from "../src/services/password.service.js";
import { loginUser, changePassword, AuthError } from "../src/services/auth.service.js";
import { hashSessionToken } from "../src/services/session.service.js";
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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@pwtest.local`;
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
    businessTimezone: "Asia/Kolkata",
    rateLimits: {
      registerMax: 50,
      registerWindowMs: 15 * 60 * 1000,
      loginIpMax: 50,
      loginIpWindowMs: 15 * 60 * 1000,
      loginAccountMax: 50,
      loginAccountWindowMs: 15 * 60 * 1000,
      csrfMax: 500,
      csrfWindowMs: 60 * 1000,
      passwordChangeUserMax: 5,
      passwordChangeIpMax: 50,
      passwordChangeWindowMs: 15 * 60 * 1000
    }
  };
}

async function fetchCsrf(agent) {
  const res = await agent.get("/api/auth/csrf");
  assert.equal(res.status, 200);
  return res.body.csrfToken;
}

describe("Phase 18 Change Password & Session Revocation", () => {
  let app;
  const ownedUserIds = [];

  async function createVerifiedUser(prefix, password = "OldPassword@123") {
    const email = uniqueEmail(prefix);
    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        fullName: `${prefix} User`,
        email,
        passwordHash,
        emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z")
      }
    });
    ownedUserIds.push(user.id);
    return { user, email, password };
  }

  async function loginAgent(email, password, rememberMe = false) {
    const agent = request.agent(app);
    const anonCsrf = await fetchCsrf(agent);
    const res = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", anonCsrf)
      .send({ email, password, rememberMe });
    assert.equal(res.status, 200);
    const csrfToken = await fetchCsrf(agent);
    return { agent, csrfToken };
  }

  async function cleanupOwnedFixtures() {
    if (ownedUserIds.length === 0) return;
    const ids = [...ownedUserIds];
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
    resetRateLimiters();
    app = createApp({ prisma, authConfig: buildTestAuthConfig() });
  });

  afterEach(async () => {
    resetRateLimiters();
    await cleanupOwnedFixtures();
  });

  after(async () => {
    await cleanupOwnedFixtures();
    await prisma.$disconnect();
  });

  it("enforces auth, CSRF, Origin, password policy, and keeps sessions valid on failed attempts", async () => {
    assert.equal((await request(app).post("/api/auth/change-password").send({})).status, 401);

    const { user, email, password } = await createVerifiedUser("pwval");
    const session1 = await loginAgent(email, password);

    // CSRF & Origin checks
    assert.equal(
      (await session1.agent.post("/api/auth/change-password").send({ currentPassword: password, newPassword: "NewPassword@123" })).status,
      403
    );
    assert.equal(
      (await session1.agent.post("/api/auth/change-password").set("X-CSRF-Token", "bad").send({ currentPassword: password, newPassword: "NewPassword@123" })).status,
      403
    );
    assert.equal(
      (
        await session1.agent
          .post("/api/auth/change-password")
          .set("X-CSRF-Token", session1.csrfToken)
          .set("Origin", "https://evil.example")
          .send({ currentPassword: password, newPassword: "NewPassword@123" })
      ).status,
      403
    );

    // Invalid payloads
    for (const badBody of [
      {},
      { currentPassword: password },
      { newPassword: "NewPassword@123" },
      { currentPassword: password, newPassword: "weak" },
      { currentPassword: password, newPassword: "NewPassword@123", userId: user.id },
      { currentPassword: password, newPassword: "NewPassword@123", extra: true }
    ]) {
      const res = await session1.agent
        .post("/api/auth/change-password")
        .set("X-CSRF-Token", session1.csrfToken)
        .send(badBody);
      assert.equal(res.status, 400);
    }

    // Identical password rejected
    const sameRes = await session1.agent
      .post("/api/auth/change-password")
      .set("X-CSRF-Token", session1.csrfToken)
      .send({ currentPassword: password, newPassword: password });
    assert.equal(sameRes.status, 400);
    assert.equal(sameRes.body.error.code, "PASSWORD_UNCHANGED");

    // Incorrect current password rejected, session remains valid
    const wrongRes = await session1.agent
      .post("/api/auth/change-password")
      .set("X-CSRF-Token", session1.csrfToken)
      .send({ currentPassword: "WrongPassword@123", newPassword: "NewPassword@123" });
    assert.equal(wrongRes.status, 400);
    assert.equal(wrongRes.body.error.code, "CURRENT_PASSWORD_INCORRECT");
    assert.equal((await session1.agent.get("/api/auth/me")).status, 200);
  });

  it("atomically changes password, revokes all user sessions & reset tokens, clears cookies, and preserves other users", async () => {
    const accA = await createVerifiedUser("pwA", "OldPassword@123");
    const accB = await createVerifiedUser("pwB", "OtherPass@123");

    const sessionA1 = await loginAgent(accA.email, accA.password, false);
    const sessionA2 = await loginAgent(accA.email, accA.password, true); // Remember Me
    const sessionB = await loginAgent(accB.email, accB.password, false);

    // Seed transaction + outstanding password reset token for Account A
    await sessionA1.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", sessionA1.csrfToken)
      .send({
        type: "expense",
        title: "Preserved Tx",
        amount: "250.00",
        category: "Food",
        date: "2026-12-01"
      });
    await prisma.passwordResetToken.create({
      data: {
        userId: accA.user.id,
        tokenHash: crypto.randomBytes(32).toString("hex"),
        expiresAt: new Date(Date.now() + 3600 * 1000)
      }
    });

    const newPassword = "NewSecurePassword@456";
    const changeRes = await sessionA1.agent
      .post("/api/auth/change-password")
      .set("X-CSRF-Token", sessionA1.csrfToken)
      .send({ currentPassword: accA.password, newPassword });

    assert.equal(changeRes.status, 200);
    assert.equal(changeRes.headers["cache-control"], "no-store");
    assert.equal(changeRes.body.requiresLogin, true);

    const setCookies = (changeRes.headers["set-cookie"] || []).join(";");
    assert.ok(setCookies.includes("expense_tracker_session=;"));
    assert.ok(setCookies.includes("expense_tracker_csrf=;"));

    // Verify new hash in PostgreSQL
    const updatedUser = await prisma.user.findUnique({ where: { id: accA.user.id } });
    assert.notEqual(updatedUser.passwordHash, accA.user.passwordHash);
    assert.equal(await verifyPassword(updatedUser.passwordHash, newPassword), true);

    // Both sessionA1 and Remember Me sessionA2 are revoked
    assert.equal((await sessionA1.agent.get("/api/auth/me")).status, 401);
    assert.equal((await sessionA2.agent.get("/api/auth/me")).status, 401);

    // Outstanding reset tokens invalidated
    const unusedTokens = await prisma.passwordResetToken.count({
      where: { userId: accA.user.id, usedAt: null }
    });
    assert.equal(unusedTokens, 0);

    // Other user's session remains valid
    assert.equal((await sessionB.agent.get("/api/auth/me")).status, 200);

    // Old password fails login, new password succeeds and financial data is preserved
    const failLogin = request.agent(app);
    const fCsrf = await fetchCsrf(failLogin);
    assert.equal(
      (await failLogin.post("/api/auth/login").set("X-CSRF-Token", fCsrf).send({ email: accA.email, password: accA.password })).status,
      401
    );

    const freshA = await loginAgent(accA.email, newPassword);
    const txAfter = await freshA.agent.get("/api/transactions");
    assert.equal(txAfter.status, 200);
    assert.equal(txAfter.body.summary.transactionCount, 1);
  });

  it("rate-limits excessive failed current-password attempts with HTTP 429 and Retry-After", async () => {
    const accA = await createVerifiedUser("pwrateA", "OldPassword@123");
    const accB = await createVerifiedUser("pwrateB", "OtherPass@123");
    const sA = await loginAgent(accA.email, accA.password);
    const sB = await loginAgent(accB.email, accB.password);

    for (let i = 0; i < 5; i += 1) {
      const res = await sA.agent
        .post("/api/auth/change-password")
        .set("X-CSRF-Token", sA.csrfToken)
        .send({ currentPassword: "WrongPassword@999", newPassword: "NewPassword@123" });
      assert.equal(res.status, 400);
    }

    const limited = await sA.agent
      .post("/api/auth/change-password")
      .set("X-CSRF-Token", sA.csrfToken)
      .send({ currentPassword: "WrongPassword@999", newPassword: "NewPassword@123" });
    assert.equal(limited.status, 429);
    assert.ok(limited.headers["retry-after"]);

    // Account B is NOT locked out by Account A's failed attempts
    const bChange = await sB.agent
      .post("/api/auth/change-password")
      .set("X-CSRF-Token", sB.csrfToken)
      .send({ currentPassword: accB.password, newPassword: "NewBPassword@456" });
    assert.equal(bChange.status, 200);
  });

  it("prevents concurrent password-change overwrites and rejects expired/revoked sessions", async () => {
    const acc = await createVerifiedUser("pwconc", "OldPassword@123");
    const s1 = await loginAgent(acc.email, acc.password);
    const s2 = await loginAgent(acc.email, acc.password);

    const [r1, r2] = await Promise.all([
      s1.agent
        .post("/api/auth/change-password")
        .set("X-CSRF-Token", s1.csrfToken)
        .send({ currentPassword: acc.password, newPassword: "NewPasswordOne@123" }),
      s2.agent
        .post("/api/auth/change-password")
        .set("X-CSRF-Token", s2.csrfToken)
        .send({ currentPassword: acc.password, newPassword: "NewPasswordTwo@456" })
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    // One succeeds (200), the other is rejected (401 if session revoked first or 409 if hash changed mid-flight)
    assert.equal(statuses[0], 200);
    assert.ok([401, 409].includes(statuses[1]), `Unexpected concurrent status ${statuses[1]}`);
  });

  it("rejects stale-login race when password changes after verifyPassword but before login transaction lock", async () => {
    const acc = await createVerifiedUser("stalelogin", "OldPassword@123");

    // Proxy prisma so loginUser pauses right before $transaction while changePassword commits
    const racingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) => {
            await changePassword(
              {
                userId: acc.user.id,
                rawToken: null,
                currentPassword: "OldPassword@123",
                newPassword: "NewPassword@456"
              },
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
          { email: acc.email, password: "OldPassword@123", rememberMe: false },
          { prisma: racingPrisma }
        ),
      (err) => err instanceof AuthError && err.status === 401 && err.code === "INVALID_CREDENTIALS"
    );

    const activeSessions = await prisma.session.count({
      where: { userId: acc.user.id, revokedAt: null }
    });
    assert.equal(activeSessions, 0);
  });

  it("rejects changePassword if requesting session is revoked while verification/hashing is in flight", async () => {
    const acc = await createVerifiedUser("midrevoke", "OldPassword@123");
    const s1 = await loginAgent(acc.email, acc.password);
    const s2 = await loginAgent(acc.email, acc.password);

    const sessions = await prisma.session.findMany({
      where: { userId: acc.user.id, revokedAt: null },
      orderBy: { createdAt: "asc" }
    });
    assert.equal(sessions.length, 2);

    // Generate a fresh rawToken for a 3rd session so we know its exact tokenHash
    const rawToken = crypto.randomBytes(32).toString("hex");
    const targetSession = await prisma.session.create({
      data: {
        userId: acc.user.id,
        tokenHash: hashSessionToken(rawToken),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      }
    });

    const racingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) => {
            await target.session.update({
              where: { id: targetSession.id },
              data: { revokedAt: new Date() }
            });
            return target.$transaction(fn);
          };
        }
        return Reflect.get(target, prop);
      }
    });

    await assert.rejects(
      () =>
        changePassword(
          {
            userId: acc.user.id,
            rawToken,
            currentPassword: acc.password,
            newPassword: "NewPassword@456"
          },
          { prisma: racingPrisma }
        ),
      (err) => err instanceof AuthError && err.status === 401 && err.code === "UNAUTHORIZED"
    );

    // Original password & other 2 sessions must remain intact
    const userRow = await prisma.user.findUnique({ where: { id: acc.user.id } });
    assert.equal(await verifyPassword(userRow.passwordHash, acc.password), true);
    assert.equal((await s1.agent.get("/api/auth/me")).status, 200);
    assert.equal((await s2.agent.get("/api/auth/me")).status, 200);
  });

  it("atomically rolls back password hash, session revocations, and reset tokens on transaction failure", async () => {
    const acc = await createVerifiedUser("rollback", "OldPassword@123");
    const s1 = await loginAgent(acc.email, acc.password);

    const resetToken = await prisma.passwordResetToken.create({
      data: {
        userId: acc.user.id,
        tokenHash: crypto.createHash("sha256").update(crypto.randomBytes(32)).digest("hex"),
        expiresAt: new Date(Date.now() + 60 * 60 * 1000)
      }
    });

    const failingPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction") {
          return async (fn) =>
            target.$transaction(async (txClient) => {
              await fn(txClient);
              throw new Error("SIMULATED_TX_ABORT");
            });
        }
        return Reflect.get(target, prop);
      }
    });

    await assert.rejects(
      () =>
        changePassword(
          {
            userId: acc.user.id,
            rawToken: null,
            currentPassword: acc.password,
            newPassword: "NewPassword@456"
          },
          { prisma: failingPrisma }
        ),
      /SIMULATED_TX_ABORT/
    );

    // Everything must remain in its pre-transaction state
    const userRow = await prisma.user.findUnique({ where: { id: acc.user.id } });
    assert.equal(await verifyPassword(userRow.passwordHash, acc.password), true);
    assert.equal((await s1.agent.get("/api/auth/me")).status, 200);

    const storedReset = await prisma.passwordResetToken.findUnique({
      where: { id: resetToken.id }
    });
    assert.equal(storedReset.usedAt, null);
  });

  it("prevents parallel rate-limit bypass and ensures invalid CSRF does not consume attempt allowance", async () => {
    const acc = await createVerifiedUser("pwparallel", "OldPassword@123");
    const { agent, csrfToken } = await loginAgent(acc.email, acc.password);

    // 4 invalid-CSRF attempts must return 403 and NOT consume the 5-attempt password-change allowance
    for (let i = 0; i < 4; i += 1) {
      const badCsrf = await agent
        .post("/api/auth/change-password")
        .set("X-CSRF-Token", "invalid-csrf-token")
        .send({ currentPassword: "WrongPassword@999", newPassword: "NewPassword@456" });
      assert.equal(badCsrf.status, 403);
    }

    // 8 parallel wrong-password attempts: at most 5 may pass into Argon2id (400), >= 3 must be 429
    const responses = await Promise.all(
      Array.from({ length: 8 }, () =>
        agent
          .post("/api/auth/change-password")
          .set("X-CSRF-Token", csrfToken)
          .send({ currentPassword: "WrongPassword@999", newPassword: "NewPassword@456" })
      )
    );

    const status400 = responses.filter((r) => r.status === 400);
    const status429 = responses.filter((r) => r.status === 429);
    assert.equal(status400.length, 5);
    assert.equal(status429.length, 3);
    for (const limitedRes of status429) {
      assert.ok(Number(limitedRes.headers["retry-after"]) >= 1);
      assert.equal(limitedRes.body.error.code, "RATE_LIMITED");
    }
  });
});
