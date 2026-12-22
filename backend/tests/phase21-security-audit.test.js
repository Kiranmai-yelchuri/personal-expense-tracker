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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@p21audit.local`;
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
      loginAccountWindowMs: 60000
    }
  };
}

describe("Phase 21 Security Audit & Deferred Regression Tests", () => {
  let app;
  const ownedUserIds = [];

  before(async () => {
    await prisma.$connect();
    app = createApp({
      prisma,
      env: { nodeEnv: "test", host: "127.0.0.1", port: 3000 },
      authConfig: buildTestAuthConfig()
    });
  });

  afterEach(() => {
    resetRateLimiters();
  });

  after(async () => {
    if (ownedUserIds.length > 0) {
      await prisma.session.deleteMany({ where: { userId: { in: ownedUserIds } } });
      await prisma.budget.deleteMany({ where: { userId: { in: ownedUserIds } } });
      await prisma.transaction.deleteMany({ where: { userId: { in: ownedUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: ownedUserIds } } });
    }
    await prisma.$disconnect();
  });

  async function createVerifiedUser(prefix) {
    const email = uniqueEmail(prefix);
    const password = "AuditPassword@123";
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

  async function loginAgent(email, password, targetApp = app) {
    const agent = request.agent(targetApp);
    const csrfRes = await agent.get("/api/auth/csrf");
    const loginRes = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrfRes.body.csrfToken)
      .send({ email, password });
    assert.equal(loginRes.status, 200);
    const authedCsrf = (await agent.get("/api/auth/csrf")).body.csrfToken;
    return { agent, csrfToken: authedCsrf };
  }

  it("rejects unsupported query parameters (including userId) on GET /api/dashboard", async () => {
    const acc = await createVerifiedUser("dashq");
    const { agent } = await loginAgent(acc.email, acc.password);

    const okRes = await agent.get("/api/dashboard");
    assert.equal(okRes.status, 200);

    const userIdParam = await agent.get(`/api/dashboard?userId=${crypto.randomUUID()}`);
    assert.equal(userIdParam.status, 400);
    assert.equal(userIdParam.body.error.code, "VALIDATION_ERROR");

    const unknownParam = await agent.get("/api/dashboard?foo=bar");
    assert.equal(unknownParam.status, 400);
    assert.equal(unknownParam.body.error.code, "VALIDATION_ERROR");
  });

  it("handles concurrent duplicate budget creation, exhausted P2034 retry, and 503 DB unavailability safely", async () => {
    const acc = await createVerifiedUser("bgtfault");
    const { agent, csrfToken } = await loginAgent(acc.email, acc.password);

    // 1. Concurrent duplicate budget creation: 1 succeeds (201), 1 returns 409 BUDGET_ALREADY_EXISTS
    const [b1, b2] = await Promise.all([
      agent
        .post("/api/budgets")
        .set("X-CSRF-Token", csrfToken)
        .send({ category: "Food", month: "2026-12", amount: "4000.00" }),
      agent
        .post("/api/budgets")
        .set("X-CSRF-Token", csrfToken)
        .send({ category: "Food", month: "2026-12", amount: "4000.00" })
    ]);
    const sortedStatuses = [b1.status, b2.status].sort((a, b) => a - b);
    assert.deepEqual(sortedStatuses, [201, 409]);

    const conflictBody = b1.status === 409 ? b1.body : b2.body;
    assert.equal(conflictBody.error.code, "BUDGET_ALREADY_EXISTS");

    // 2. Exhausted Prisma P2034 retry fallback -> 409 BUDGET_CONFLICT with zero partial writes
    let p2034Calls = 0;
    let injectP2034 = false;
    const p2034Prisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction" && injectP2034) {
          return async () => {
            p2034Calls += 1;
            const err = new Error("Serialization failure");
            err.code = "P2034";
            throw err;
          };
        }
        return Reflect.get(target, prop);
      }
    });
    const p2034App = createApp({
      prisma: p2034Prisma,
      env: { nodeEnv: "test", host: "127.0.0.1", port: 3000 },
      authConfig: buildTestAuthConfig()
    });
    const p2034Session = await loginAgent(acc.email, acc.password, p2034App);
    injectP2034 = true;
    const p2034Res = await p2034Session.agent
      .post("/api/budgets")
      .set("X-CSRF-Token", p2034Session.csrfToken)
      .send({ category: "Travel", month: "2026-12", amount: "2000.00" });
    injectP2034 = false;
    assert.equal(p2034Res.status, 409);
    assert.equal(p2034Res.body.error.code, "BUDGET_CONFLICT");
    assert.ok(p2034Calls >= 3, `Expected retry attempts, got ${p2034Calls}`);

    // Verify no partial Travel budget was created
    const travelCount = await prisma.budget.count({
      where: { userId: acc.user.id, category: "Travel" }
    });
    assert.equal(travelCount, 0);

    // 3. Budget DB unavailability -> 503 DATABASE_UNAVAILABLE
    let injectDbDown = false;
    const dbDownPrisma = new Proxy(prisma, {
      get(target, prop) {
        if (prop === "$transaction" && injectDbDown) {
          return async () => {
            const err = new Error("Can't reach database server");
            err.code = "P1001";
            throw err;
          };
        }
        return Reflect.get(target, prop);
      }
    });
    const dbDownApp = createApp({
      prisma: dbDownPrisma,
      env: { nodeEnv: "test", host: "127.0.0.1", port: 3000 },
      authConfig: buildTestAuthConfig()
    });
    const dbDownSession = await loginAgent(acc.email, acc.password, dbDownApp);
    injectDbDown = true;
    const dbDownRes = await dbDownSession.agent.get("/api/budgets?month=2026-12");
    injectDbDown = false;
    assert.equal(dbDownRes.status, 503);
    assert.equal(dbDownRes.body.error.code, "DATABASE_UNAVAILABLE");
  });

  it("neutralizes injection/prototype-pollution/oversized payloads and rejects invalid UUIDs safely", async () => {
    const acc = await createVerifiedUser("inj");
    const { agent, csrfToken } = await loginAgent(acc.email, acc.password);

    // SQLi & XSS strings are stored literally via parameterized queries without execution or error
    const sqliTitle = "Lunch'; DROP TABLE transactions; -- <img src=x onerror=alert(1)>";
    const createRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: sqliTitle,
        type: "expense",
        category: "Food",
        amount: "100.00",
        date: "2026-12-09",
        notes: "<script>alert('xss')</script>"
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.body.transaction.title, sqliTitle);

    // Prototype pollution / mass assignment rejected by strict Zod schemas
    const protoRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send(
        JSON.stringify({
          title: "Normal",
          type: "expense",
          category: "Food",
          amount: "50.00",
          date: "2026-12-09",
          userId: crypto.randomUUID(),
          __proto__: { polluted: true }
        })
      )
      .set("Content-Type", "application/json");
    assert.equal(protoRes.status, 400);
    assert.equal(({}).polluted, undefined);

    // Invalid UUID -> 400 without leaking stack traces
    const badUuid = await agent.get("/api/transactions/not-a-uuid");
    assert.equal(badUuid.status, 400);
    assert.equal(badUuid.body.error?.stack, undefined);

    // Oversized body (> 100kb) -> 413 PAYLOAD_TOO_LARGE
    const hugeTitle = "A".repeat(120 * 1024);
    const hugeRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: hugeTitle,
        type: "expense",
        category: "Food",
        amount: "10.00",
        date: "2026-12-09"
      });
    assert.equal(hugeRes.status, 413);
    assert.equal(hugeRes.body.error.code, "PAYLOAD_TOO_LARGE");
  });
});
