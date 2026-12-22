import { describe, it, before, after, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { hashSessionToken } from "../src/services/session.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";

loadEnvFile();

const testDbUrl = process.env.TEST_DATABASE_URL;
assert.ok(testDbUrl, "TEST_DATABASE_URL must be configured in backend/.env");

const parsedUrl = new URL(testDbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
assert.equal(
  dbName,
  "expense_tracker_test",
  `Refusing to run auth tests against "${dbName}". Must target "expense_tracker_test".`
);

const prisma = new PrismaClient({
  datasources: { db: { url: testDbUrl } }
});

const SUITE_RUN_ID = crypto.randomUUID().slice(0, 8);
const TEST_CSRF_SECRET = crypto.randomBytes(32).toString("hex");

function uniqueEmail(prefix) {
  return `${prefix}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@authtest.local`;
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
      registerMax: 5,
      registerWindowMs: 15 * 60 * 1000,
      loginIpMax: 10,
      loginIpWindowMs: 15 * 60 * 1000,
      loginAccountMax: 5,
      loginAccountWindowMs: 15 * 60 * 1000,
      csrfMax: 60,
      csrfWindowMs: 60 * 1000,
      ...rateOverrides
    }
  };
}

async function fetchCsrf(agent) {
  const res = await agent.get("/api/auth/csrf");
  assert.equal(res.status, 200);
  assert.equal(res.headers["cache-control"], "no-store");
  assert.ok(res.body.csrfToken);
  return res.body.csrfToken;
}

describe("Phase 12 Authentication Integration Tests", () => {
  let app;
  const ownedEmails = [];

  function trackEmail(email) {
    ownedEmails.push(email.trim().toLowerCase());
    return email;
  }

  async function cleanupOwnedFixtures() {
    if (ownedEmails.length === 0) {
      return;
    }
    const emails = [...new Set(ownedEmails)];
    ownedEmails.length = 0;

    const users = await prisma.user.findMany({
      where: { email: { in: emails } },
      select: { id: true }
    });
    const userIds = users.map((u) => u.id);
    if (userIds.length === 0) {
      return;
    }

    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.session.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.budget.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.transaction.deleteMany({ where: { userId: { in: userIds } } });
    await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  }

  before(async () => {
    await prisma.$connect();
  });

  beforeEach(() => {
    resetRateLimiters();
    app = createApp({
      prisma,
      authConfig: buildTestAuthConfig(),
      emailService: {
        async sendVerificationEmail() {
          return { delivered: true, messageId: "test-msg-id", correlationId: "test-corr" };
        },
        async sendPasswordResetEmail() {
          return { delivered: true, messageId: "test-msg-id", correlationId: "test-corr" };
        }
      }
    });
  });

  afterEach(async () => {
    await cleanupOwnedFixtures();
  });

  after(async () => {
    await cleanupOwnedFixtures();
    await prisma.$disconnect();
  });

  describe("Registration", () => {
    it("registers an unverified user with Argon2id hash, normalized email, and no session", async () => {
      const email = trackEmail(uniqueEmail("alice.tester"));
      const agent = request.agent(app);
      const csrfToken = await fetchCsrf(agent);

      const res = await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrfToken)
        .send({
          fullName: "  Alice Tester  ",
          email: `  ${email.toUpperCase()} `,
          password: "ValidPassword@123"
        });

      assert.equal(res.status, 202);
      assert.equal(
        res.body.message,
        "If your registration can be completed, please check your email for verification instructions."
      );
      assert.equal(res.body.user, undefined);
      assert.equal(res.body.passwordHash, undefined);
      assert.equal(
        (res.headers["set-cookie"] || []).some((c) => c.startsWith("expense_tracker_session=")),
        false
      );

      const dbUser = await prisma.user.findUnique({ where: { email } });
      assert.ok(dbUser);
      assert.equal(dbUser.fullName, "Alice Tester");
      assert.equal(dbUser.emailVerifiedAt, null);
      assert.notEqual(dbUser.passwordHash, "ValidPassword@123");
      assert.equal(dbUser.passwordHash.startsWith("$argon2id$"), true);

      const sessions = await prisma.session.findMany({ where: { userId: dbUser.id } });
      assert.equal(sessions.length, 0);
    });

    it("returns enumeration-resistant 202 for duplicate and case-insensitive duplicate emails", async () => {
      const email = trackEmail(uniqueEmail("dup"));
      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const first = await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrf)
        .send({
          fullName: "First User",
          email,
          password: "ValidPassword@123"
        });
      assert.equal(first.status, 202);

      const second = await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrf)
        .send({
          fullName: "Second User",
          email: email.toUpperCase(),
          password: "ValidPassword@123"
        });
      assert.equal(second.status, 202);
      assert.deepEqual(second.body, first.body);

      const users = await prisma.user.findMany({ where: { email } });
      assert.equal(users.length, 1);
    });

    it("handles concurrent duplicate registrations safely", async () => {
      const email = trackEmail(uniqueEmail("race"));
      const agent1 = request.agent(app);
      const agent2 = request.agent(app);
      const csrf1 = await fetchCsrf(agent1);
      const csrf2 = await fetchCsrf(agent2);

      const payload = {
        fullName: "Race User",
        email,
        password: "ValidPassword@123"
      };

      const [r1, r2] = await Promise.all([
        agent1.post("/api/auth/register").set("X-CSRF-Token", csrf1).send(payload),
        agent2.post("/api/auth/register").set("X-CSRF-Token", csrf2).send(payload)
      ]);

      assert.equal(r1.status, 202);
      assert.equal(r2.status, 202);

      const count = await prisma.user.count({ where: { email } });
      assert.equal(count, 1);
    });

    it("rejects missing fields, invalid email, and password policy violations", async () => {
      const customApp = createApp({
        prisma,
        authConfig: buildTestAuthConfig({ registerMax: 50 })
      });
      const agent = request.agent(customApp);
      const csrf = await fetchCsrf(agent);

      const invalidPayloads = [
        { email: "a@b.com", password: "ValidPassword@123" },
        { fullName: "A", email: "not-an-email", password: "ValidPassword@123" },
        { fullName: "A", email: "a@b.com", password: "Ab1@" },
        { fullName: "A", email: "a@b.com", password: "lowercase1@password" },
        { fullName: "A", email: "a@b.com", password: "UPPERCASE1@PASSWORD" },
        { fullName: "A", email: "a@b.com", password: "NoNumber@Password" },
        { fullName: "A", email: "a@b.com", password: "NoSpecial123Password" },
        { fullName: "A", email: "a@b.com", password: "Aa1@" + "x".repeat(125) }
      ];

      for (const body of invalidPayloads) {
        const res = await agent
          .post("/api/auth/register")
          .set("X-CSRF-Token", csrf)
          .send(body);
        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, "VALIDATION_ERROR");
      }
    });
  });

  describe("Login, Remember Me & Sessions", () => {
    it("logs in a synthetic verified user (case-insensitive email) and enforces 24h session & cookie security", async () => {
      const email = trackEmail(uniqueEmail("verified"));
      const passwordHash = await hashPassword("ValidPassword@123");
      const user = await prisma.user.create({
        data: {
          fullName: "Verified User",
          email,
          passwordHash,
          emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z")
        }
      });

      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const res = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({
          email: `  ${email.toUpperCase()} `,
          password: "ValidPassword@123",
          rememberMe: true
        });

      assert.equal(res.status, 200);
      assert.equal(res.body.user.id, user.id);
      assert.equal(res.body.user.email, email);
      assert.equal(res.body.user.emailVerified, true);
      assert.equal(res.body.user.passwordHash, undefined);
      assert.equal(res.body.token, undefined);

      const cookies = res.headers["set-cookie"] || [];
      const sessionCookie = cookies.find((c) => c.startsWith("expense_tracker_session="));
      assert.ok(sessionCookie);
      assert.equal(sessionCookie.includes("HttpOnly"), true);
      assert.equal(sessionCookie.includes("SameSite=Lax"), true);
      assert.equal(sessionCookie.includes("Path=/"), true);
      assert.equal(sessionCookie.includes("Domain="), false);
      assert.equal(sessionCookie.includes("Expires="), true);

      const rawToken = sessionCookie.split(";")[0].split("=")[1];
      const sessions = await prisma.session.findMany({ where: { userId: user.id } });
      assert.equal(sessions.length, 1);
      assert.notEqual(sessions[0].tokenHash, rawToken);
      assert.equal(sessions[0].tokenHash, hashSessionToken(rawToken));
      assert.equal(
        sessions[0].expiresAt.getTime() - sessions[0].createdAt.getTime(),
        24 * 60 * 60 * 1000
      );
    });

    it("issues browser-session cookie when rememberMe is false and supports multiple devices", async () => {
      const email = trackEmail(uniqueEmail("multi"));
      const passwordHash = await hashPassword("ValidPassword@123");
      const user = await prisma.user.create({
        data: {
          fullName: "Multi Device",
          email,
          passwordHash,
          emailVerifiedAt: new Date()
        }
      });

      const agent1 = request.agent(app);
      const agent2 = request.agent(app);
      const csrf1 = await fetchCsrf(agent1);
      const csrf2 = await fetchCsrf(agent2);

      const res1 = await agent1
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf1)
        .send({ email, password: "ValidPassword@123", rememberMe: false });
      const res2 = await agent2
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf2)
        .send({ email, password: "ValidPassword@123" });

      assert.equal(res1.status, 200);
      assert.equal(res2.status, 200);

      const c1 = (res1.headers["set-cookie"] || []).find((c) => c.startsWith("expense_tracker_session="));
      const c2 = (res2.headers["set-cookie"] || []).find((c) => c.startsWith("expense_tracker_session="));
      assert.equal(c1.includes("Max-Age="), false);
      assert.equal(c1.includes("Expires="), false);
      assert.notEqual(c1.split(";")[0], c2.split(";")[0]);

      const sessions = await prisma.session.findMany({ where: { userId: user.id } });
      assert.equal(sessions.length, 2);
    });

    it("rejects wrong password, nonexistent email, and unverified accounts without creating sessions", async () => {
      const email = trackEmail(uniqueEmail("unverified"));
      const passwordHash = await hashPassword("ValidPassword@123");
      const unverified = await prisma.user.create({
        data: {
          fullName: "Unverified",
          email,
          passwordHash,
          emailVerifiedAt: null
        }
      });

      const agent = request.agent(app);
      const csrf = await fetchCsrf(agent);

      const badPass = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email, password: "WrongPassword@123" });
      assert.equal(badPass.status, 401);
      assert.equal(badPass.body.error.code, "INVALID_CREDENTIALS");

      const nonExist = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email: uniqueEmail("missing"), password: "ValidPassword@123" });
      assert.equal(nonExist.status, 401);
      assert.deepEqual(nonExist.body, badPass.body);

      const validUnverified = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email, password: "ValidPassword@123" });
      assert.equal(validUnverified.status, 403);
      assert.equal(validUnverified.body.error.code, "EMAIL_NOT_VERIFIED");

      const sessions = await prisma.session.findMany({ where: { userId: unverified.id } });
      assert.equal(sessions.length, 0);
    });
  });

  describe("Auth Middleware (/api/auth/me) & Logout", () => {
    it("authenticates /api/auth/me and rejects missing, malformed, unknown, expired, and ineligible sessions", async () => {
      const email = trackEmail(uniqueEmail("me"));
      const passwordHash = await hashPassword("ValidPassword@123");
      const user = await prisma.user.create({
        data: {
          fullName: "Me User",
          email,
          passwordHash,
          emailVerifiedAt: new Date()
        }
      });

      const agent = request.agent(app);
      const anonCsrf = await fetchCsrf(agent);
      await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", anonCsrf)
        .send({ email, password: "ValidPassword@123" });

      const meRes = await agent.get("/api/auth/me");
      assert.equal(meRes.status, 200);
      assert.equal(meRes.headers["cache-control"], "no-store");
      assert.equal(meRes.body.user.email, email);
      assert.equal(meRes.body.user.passwordHash, undefined);

      // Missing, malformed, unknown
      assert.equal((await request(app).get("/api/auth/me")).status, 401);
      assert.equal(
        (await request(app).get("/api/auth/me").set("Cookie", "expense_tracker_session=bad")).status,
        401
      );
      assert.equal(
        (
          await request(app)
            .get("/api/auth/me")
            .set("Cookie", `expense_tracker_session=${"a".repeat(43)}`)
        ).status,
        401
      );

      // Expired session rejected
      const expiredToken = crypto.randomBytes(32).toString("base64url");
      await prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: hashSessionToken(expiredToken),
          createdAt: new Date(Date.now() - 48 * 3600 * 1000),
          expiresAt: new Date(Date.now() - 24 * 3600 * 1000)
        }
      });
      assert.equal(
        (
          await request(app)
            .get("/api/auth/me")
            .set("Cookie", `expense_tracker_session=${expiredToken}`)
        ).status,
        401
      );

      // Ineligible (unverified) user rejected even with active session
      const unverifiedUser = await prisma.user.create({
        data: {
          fullName: "Ineligible User",
          email: trackEmail(uniqueEmail("ineligible")),
          passwordHash,
          emailVerifiedAt: null
        }
      });
      const unverifiedToken = crypto.randomBytes(32).toString("base64url");
      await prisma.session.create({
        data: {
          userId: unverifiedUser.id,
          tokenHash: hashSessionToken(unverifiedToken),
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 24 * 3600 * 1000)
        }
      });
      assert.equal(
        (
          await request(app)
            .get("/api/auth/me")
            .set("Cookie", `expense_tracker_session=${unverifiedToken}`)
        ).status,
        401
      );
    });

    it("logs out only the current session, preserves other device sessions, and is idempotent", async () => {
      const email = trackEmail(uniqueEmail("logout"));
      const passwordHash = await hashPassword("ValidPassword@123");
      await prisma.user.create({
        data: {
          fullName: "Logout User",
          email,
          passwordHash,
          emailVerifiedAt: new Date()
        }
      });

      const device1 = request.agent(app);
      const device2 = request.agent(app);

      const csrf1 = await fetchCsrf(device1);
      const l1 = await device1
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf1)
        .send({ email, password: "ValidPassword@123" });
      assert.equal(l1.status, 200);

      const csrf2 = await fetchCsrf(device2);
      const l2 = await device2
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf2)
        .send({ email, password: "ValidPassword@123" });
      assert.equal(l2.status, 200);

      const sessionCsrf1 = await fetchCsrf(device1);
      const logoutRes = await device1
        .post("/api/auth/logout")
        .set("X-CSRF-Token", sessionCsrf1);
      assert.equal(logoutRes.status, 200);

      assert.equal((await device1.get("/api/auth/me")).status, 401);
      assert.equal((await device2.get("/api/auth/me")).status, 200);

      const repeatCsrf = await fetchCsrf(device1);
      const repeatRes = await device1
        .post("/api/auth/logout")
        .set("X-CSRF-Token", repeatCsrf);
      assert.equal(repeatRes.status, 200);
    });
  });

  describe("CSRF Protection & Rate Limiting", () => {
    it("enforces CSRF tokens, origin validation, and auth-state token rotation", async () => {
      const email = trackEmail(uniqueEmail("csrf"));
      const passwordHash = await hashPassword("ValidPassword@123");
      await prisma.user.create({
        data: {
          fullName: "CSRF User",
          email,
          passwordHash,
          emailVerifiedAt: new Date()
        }
      });

      const agent = request.agent(app);
      const anonCsrf = await fetchCsrf(agent);

      const missingRes = await agent
        .post("/api/auth/login")
        .send({ email, password: "ValidPassword@123" });
      assert.equal(missingRes.status, 403);

      const originRes = await agent
        .post("/api/auth/login")
        .set("Origin", "https://evil.example.com")
        .set("X-CSRF-Token", anonCsrf)
        .send({ email, password: "ValidPassword@123" });
      assert.equal(originRes.status, 403);
      assert.equal(originRes.body.error.code, "CSRF_INVALID_ORIGIN");

      const mismatchRes = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", "tampered.token")
        .send({ email, password: "ValidPassword@123" });
      assert.equal(mismatchRes.status, 403);

      const loginRes = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", anonCsrf)
        .send({ email, password: "ValidPassword@123" });
      assert.equal(loginRes.status, 200);

      // Anonymous CSRF token cannot authorize authenticated logout
      const staleLogout = await agent
        .post("/api/auth/logout")
        .set("X-CSRF-Token", anonCsrf);
      assert.equal(staleLogout.status, 403);
    });

    it("rate-limits excessive login and registration attempts with HTTP 429 and Retry-After", async () => {
      const limitedApp = createApp({
        prisma,
        authConfig: buildTestAuthConfig({
          registerMax: 2,
          loginIpMax: 10,
          loginAccountMax: 2
        })
      });

      const agent = request.agent(limitedApp);
      const csrf = await fetchCsrf(agent);

      await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrf)
        .send({ fullName: "R1", email: trackEmail(uniqueEmail("r1")), password: "ValidPassword@123" });
      await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrf)
        .send({ fullName: "R2", email: trackEmail(uniqueEmail("r2")), password: "ValidPassword@123" });
      const regLimited = await agent
        .post("/api/auth/register")
        .set("X-CSRF-Token", csrf)
        .send({ fullName: "R3", email: trackEmail(uniqueEmail("r3")), password: "ValidPassword@123" });
      assert.equal(regLimited.status, 429);
      assert.ok(regLimited.headers["retry-after"]);

      const victimEmail = uniqueEmail("victim");
      await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email: victimEmail, password: "WrongPassword@123" });
      await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email: victimEmail, password: "WrongPassword@123" });
      const loginLimited = await agent
        .post("/api/auth/login")
        .set("X-CSRF-Token", csrf)
        .send({ email: victimEmail, password: "WrongPassword@123" });
      assert.equal(loginLimited.status, 429);
      assert.ok(loginLimited.headers["retry-after"]);
    });
  });
});
