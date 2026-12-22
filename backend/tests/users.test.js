import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@userstest.local`;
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

describe("Phase 18 User Profile & Theme Preferences APIs", () => {
  let app;
  const ownedUserIds = [];

  async function createVerifiedAgent(prefix, fullName = `${prefix} User`) {
    const email = uniqueEmail(prefix);
    const passwordHash = await hashPassword("ValidPassword@123");
    const user = await prisma.user.create({
      data: {
        fullName,
        email,
        passwordHash,
        emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z")
      }
    });
    ownedUserIds.push(user.id);

    const agent = request.agent(app);
    const anonCsrf = await fetchCsrf(agent);
    const loginRes = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", anonCsrf)
      .send({ email, password: "ValidPassword@123" });
    assert.equal(loginRes.status, 200);

    const csrfToken = await fetchCsrf(agent);
    return { user, email, agent, csrfToken };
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
    await cleanupOwnedFixtures();
  });

  after(async () => {
    await cleanupOwnedFixtures();
    await prisma.$disconnect();
  });

  it("enforces auth, Cache-Control, safe serialization, and query validation on GET /api/users/me", async () => {
    assert.equal((await request(app).get("/api/users/me")).status, 401);

    const { user, agent } = await createVerifiedAgent("profileget", "Priya Sharma");
    const res = await agent.get("/api/users/me");
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.body.user.id, user.id);
    assert.equal(res.body.user.fullName, "Priya Sharma");
    assert.equal(res.body.user.email, user.email);
    assert.equal(res.body.user.emailVerified, true);
    assert.equal(res.body.user.themePreference, "light");
    assert.ok(res.body.user.createdAt);
    assert.ok(res.body.user.updatedAt);
    assert.equal(res.body.user.passwordHash, undefined);
    assert.equal(res.body.user.emailVerifiedAt, undefined);

    // Rejects unsupported query parameters
    const badQuery = await agent.get("/api/users/me?extra=1");
    assert.equal(badQuery.status, 400);
  });

  it("updates fullName cleanly, rejects invalid/mass-assignment payloads, and preserves sessions & financial records", async () => {
    const userA = await createVerifiedAgent("nameA", "Initial Name");
    const userB = await createVerifiedAgent("nameB", "Other User");

    // Seed a financial record for userA
    await userA.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({
        type: "expense",
        title: "Keep Me",
        amount: "100.00",
        category: "Food",
        date: "2026-12-01"
      });

    // Missing/invalid CSRF and invalid Origin rejected
    assert.equal((await userA.agent.patch("/api/users/me").send({ fullName: "X" })).status, 403);
    assert.equal(
      (await userA.agent.patch("/api/users/me").set("X-CSRF-Token", "bad").send({ fullName: "X" })).status,
      403
    );
    assert.equal(
      (
        await userA.agent
          .patch("/api/users/me")
          .set("X-CSRF-Token", userA.csrfToken)
          .set("Origin", "https://evil.example")
          .send({ fullName: "X" })
      ).status,
      403
    );

    // Invalid payloads rejected
    const invalidPayloads = [
      {},
      { fullName: "   " },
      { fullName: "A".repeat(101) },
      { fullName: 123 },
      { fullName: "Valid Name", email: "hacked@example.com" },
      { fullName: "Valid Name", userId: userB.user.id },
      { fullName: "Valid Name", passwordHash: "fake" },
      { fullName: "Valid Name", emailVerifiedAt: null },
      { fullName: "Valid Name", themePreference: "dark" },
      { fullName: "Valid Name", unknownField: true }
    ];

    for (const payload of invalidPayloads) {
      const bad = await userA.agent
        .patch("/api/users/me")
        .set("X-CSRF-Token", userA.csrfToken)
        .send(payload);
      assert.equal(bad.status, 400, `Expected 400 for ${JSON.stringify(payload)}`);
    }

    // Valid Unicode + trimmed update
    const upd = await userA.agent
      .patch("/api/users/me")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ fullName: "  José Álvarez  " });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.user.fullName, "José Álvarez");
    assert.equal(upd.body.user.email, userA.email);

    // Reflected in /api/auth/me and PostgreSQL; session preserved
    const authMe = await userA.agent.get("/api/auth/me");
    assert.equal(authMe.status, 200);
    assert.equal(authMe.body.user.fullName, "José Álvarez");

    // Account B untouched, financial records untouched
    const bMe = await userB.agent.get("/api/users/me");
    assert.equal(bMe.body.user.fullName, "Other User");
    const txRes = await userA.agent.get("/api/transactions");
    assert.equal(txRes.body.summary.transactionCount, 1);
  });

  it("persists themePreference in PostgreSQL across logins and sessions with strict validation & isolation", async () => {
    // Newly registered user receives light default
    const anon = request.agent(app);
    const anonCsrf = await fetchCsrf(anon);
    const regEmail = uniqueEmail("newreg");
    const regRes = await anon
      .post("/api/auth/register")
      .set("X-CSRF-Token", anonCsrf)
      .send({ fullName: "New Reg", email: regEmail, password: "ValidPassword@123" });
    assert.equal(regRes.status, 202);
    const createdReg = await prisma.user.findUnique({ where: { email: regEmail } });
    ownedUserIds.push(createdReg.id);
    assert.equal(createdReg.themePreference, "light");

    const userA = await createVerifiedAgent("themeA");
    const userB = await createVerifiedAgent("themeB");

    // Unauthenticated & CSRF checks
    assert.equal((await request(app).patch("/api/users/me/preferences").send({ themePreference: "dark" })).status, 401);
    assert.equal((await userA.agent.patch("/api/users/me/preferences").send({ themePreference: "dark" })).status, 403);
    assert.equal(
      (
        await userA.agent
          .patch("/api/users/me/preferences")
          .set("X-CSRF-Token", userA.csrfToken)
          .set("Origin", "https://evil.example")
          .send({ themePreference: "dark" })
      ).status,
      403
    );

    // Invalid preference payloads
    for (const badPayload of [
      {},
      { themePreference: "system" },
      { themePreference: null },
      { themePreference: 1 },
      { themePreference: "dark", userId: userB.user.id },
      { themePreference: "dark", extra: 1 }
    ]) {
      const bad = await userA.agent
        .patch("/api/users/me/preferences")
        .set("X-CSRF-Token", userA.csrfToken)
        .send(badPayload);
      assert.equal(bad.status, 400);
    }

    // Update to dark
    const darkRes = await userA.agent
      .patch("/api/users/me/preferences")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ themePreference: "dark" });
    assert.equal(darkRes.status, 200);
    assert.equal(darkRes.body.preferences.themePreference, "dark");

    // Repeated identical update is safe
    const darkAgain = await userA.agent
      .patch("/api/users/me/preferences")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ themePreference: "dark" });
    assert.equal(darkAgain.status, 200);

    // Second login session receives dark themePreference
    const device2 = request.agent(app);
    const d2Csrf = await fetchCsrf(device2);
    const d2Login = await device2
      .post("/api/auth/login")
      .set("X-CSRF-Token", d2Csrf)
      .send({ email: userA.email, password: "ValidPassword@123" });
    assert.equal(d2Login.status, 200);
    assert.equal(d2Login.body.user.themePreference, "dark");
    assert.equal((await device2.get("/api/users/me")).body.user.themePreference, "dark");

    // User B stays light
    assert.equal((await userB.agent.get("/api/users/me")).body.user.themePreference, "light");

    // Update back to light
    const lightRes = await userA.agent
      .patch("/api/users/me/preferences")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ themePreference: "light" });
    assert.equal(lightRes.status, 200);
    assert.equal(lightRes.body.preferences.themePreference, "light");
  });
});
