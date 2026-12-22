import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";
import { getDashboardData } from "../src/services/dashboard.service.js";
import { getCurrentMonthInTimezone, parseDateOnlyToUtcMidnight } from "../src/utils/dates.js";
import { addMonthsToYearMonth } from "../src/utils/analytics-periods.js";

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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@dashtest.local`;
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
      csrfWindowMs: 60 * 1000
    }
  };
}

async function fetchCsrf(agent) {
  const res = await agent.get("/api/auth/csrf");
  assert.equal(res.status, 200);
  return res.body.csrfToken;
}

describe("Phase 17 Dashboard REST API & Service", () => {
  let app;
  const ownedUserIds = [];

  async function createVerifiedAgent(prefix) {
    const email = uniqueEmail(prefix);
    const passwordHash = await hashPassword("ValidPassword@123");
    const user = await prisma.user.create({
      data: {
        fullName: `${prefix} User`,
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
    return { user, agent, csrfToken };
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

  it("enforces authentication and returns Cache-Control: no-store with empty-account defaults", async () => {
    const unauth = await request(app).get("/api/dashboard");
    assert.equal(unauth.status, 401);

    const { agent } = await createVerifiedAgent("empty");
    const currentMonth = getCurrentMonthInTimezone("Asia/Kolkata");

    const res = await agent.get("/api/dashboard");
    assert.equal(res.status, 200);
    assert.equal(res.headers["cache-control"], "no-store");
    assert.equal(res.body.currentMonth, currentMonth);
    assert.equal(res.body.timezone, "Asia/Kolkata");
    assert.deepEqual(res.body.summary, {
      totalIncome: "0.00",
      totalExpenses: "0.00",
      balance: "0.00",
      transactionCount: 0
    });
    assert.deepEqual(res.body.expenseByCategory, []);
    assert.equal(res.body.monthlyOverview.length, 6);
    assert.equal(res.body.monthlyOverview[5].month, currentMonth);
    for (const bucket of res.body.monthlyOverview) {
      assert.equal(bucket.income, "0.00");
      assert.equal(bucket.expenses, "0.00");
    }
    assert.deepEqual(res.body.recentTransactions, []);
  });

  it("aggregates current-month totals, category breakdown, 6-month overview, and latest 5 across >10 transactions", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("agg");
    const currentMonth = getCurrentMonthInTimezone("Asia/Kolkata");
    const prevMonth = addMonthsToYearMonth(currentMonth, -1);
    const oldestIn6 = addMonthsToYearMonth(currentMonth, -5);
    const outside6 = addMonthsToYearMonth(currentMonth, -6);

    // 11 current-month transactions + 2 older transactions
    const txs = [
      { type: "income", title: "Salary", amount: "10000.00", category: "Salary", date: `${currentMonth}-01` },
      { type: "expense", title: "Food 1", amount: "250.50", category: "Food", date: `${currentMonth}-02` },
      { type: "expense", title: "Food 2", amount: "100.25", category: "Food", date: `${currentMonth}-02` },
      { type: "expense", title: "Travel 1", amount: "300.00", category: "Travel", date: `${currentMonth}-03` },
      { type: "expense", title: "Bills 1", amount: "500.00", category: "Bills", date: `${currentMonth}-04` },
      { type: "expense", title: "Health 1", amount: "150.00", category: "Health", date: `${currentMonth}-05` },
      { type: "expense", title: "Edu 1", amount: "200.00", category: "Education", date: `${currentMonth}-06` },
      { type: "expense", title: "Shop 1", amount: "400.00", category: "Shopping", date: `${currentMonth}-07` },
      { type: "expense", title: "Ent 1", amount: "120.00", category: "Entertainment", date: `${currentMonth}-08` },
      { type: "expense", title: "Other 1", amount: "80.00", category: "Other", date: `${currentMonth}-08` },
      { type: "income", title: "Bonus", amount: "500.00", category: "Other", date: `${currentMonth}-08` },
      // Previous month (must NOT be in current summary, MUST be in 6-month overview)
      { type: "income", title: "Prev Salary", amount: "9000.00", category: "Salary", date: `${prevMonth}-15` },
      // 5 months ago (in 6-month overview)
      { type: "expense", title: "Oldest 6m", amount: "75.00", category: "Food", date: `${oldestIn6}-10` },
      // 6 months ago (outside 6-month overview)
      { type: "expense", title: "Outside 6m", amount: "999.00", category: "Food", date: `${outside6}-10` }
    ];

    for (const tx of txs) {
      const res = await agent.post("/api/transactions").set("X-CSRF-Token", csrfToken).send(tx);
      assert.equal(res.status, 201);
    }

    const dashRes = await agent.get("/api/dashboard");
    assert.equal(dashRes.status, 200);
    assert.deepEqual(dashRes.body.summary, {
      totalIncome: "10500.00",
      totalExpenses: "2100.75",
      balance: "8399.25",
      transactionCount: 11
    });

    // Category breakdown excludes income ("Salary", "Other" income) & reconciles with totalExpenses
    const catSum = dashRes.body.expenseByCategory.reduce(
      (acc, c) => acc + Math.round(Number(c.amount) * 100),
      0
    );
    assert.equal(catSum, 210075);
    assert.equal(dashRes.body.expenseByCategory[0].category, "Bills");
    assert.equal(dashRes.body.expenseByCategory[0].amount, "500.00");

    // 6 monthly buckets ascending
    assert.equal(dashRes.body.monthlyOverview.length, 6);
    assert.equal(dashRes.body.monthlyOverview[0].month, oldestIn6);
    assert.equal(dashRes.body.monthlyOverview[0].expenses, "75.00");
    assert.equal(dashRes.body.monthlyOverview[4].month, prevMonth);
    assert.equal(dashRes.body.monthlyOverview[4].income, "9000.00");
    assert.equal(dashRes.body.monthlyOverview[5].month, currentMonth);
    assert.equal(dashRes.body.monthlyOverview[5].income, "10500.00");
    assert.equal(dashRes.body.monthlyOverview[5].expenses, "2100.75");

    // Latest 5 transactions across all dates
    assert.equal(dashRes.body.recentTransactions.length, 5);
    assert.equal(dashRes.body.recentTransactions[0].date, `${currentMonth}-08`);
    assert.equal(dashRes.body.recentTransactions[0].userId, undefined);
  });

  it("supports negative balances, aggregates exceeding single-tx limit, year boundary, and Asia/Kolkata midnight", async () => {
    const email = uniqueEmail("bigint");
    const passwordHash = await hashPassword("ValidPassword@123");
    const user = await prisma.user.create({
      data: {
        fullName: "BigInt User",
        email,
        passwordHash,
        emailVerifiedAt: new Date("2026-12-01T00:00:00.000Z")
      }
    });
    ownedUserIds.push(user.id);

    // Two expenses of 9,000,000,000,000.00 INR -> sum 18,000,000,000,000.00 (> MAX_AMOUNT_PAISE)
    await prisma.transaction.createMany({
      data: [
        {
          userId: user.id,
          type: "expense",
          title: "Huge 1",
          amountPaise: 900000000000000n,
          category: "Bills",
          date: parseDateOnlyToUtcMidnight("2027-01-05")
        },
        {
          userId: user.id,
          type: "expense",
          title: "Huge 2",
          amountPaise: 900000000000000n,
          category: "Other",
          date: parseDateOnlyToUtcMidnight("2027-01-10")
        }
      ]
    });

    // 2026-12-31 19:00 UTC is 2027-01-01 00:30 IST -> currentMonth = "2027-01"
    const istNewYear = new Date("2026-12-31T19:00:00.000Z");
    const data = await getDashboardData(user.id, {
      prisma,
      businessTimezone: "Asia/Kolkata",
      now: istNewYear
    });

    assert.equal(data.currentMonth, "2027-01");
    assert.equal(data.summary.totalIncome, "0.00");
    assert.equal(data.summary.totalExpenses, "18000000000000.00");
    assert.equal(data.summary.balance, "-18000000000000.00");
    assert.equal(data.monthlyOverview[0].month, "2026-08");
    assert.equal(data.monthlyOverview[5].month, "2027-01");
  });

  it("enforces strict cross-account isolation and rejects client-supplied userId query param", async () => {
    const userA = await createVerifiedAgent("usera");
    const userB = await createVerifiedAgent("userb");
    const currentMonth = getCurrentMonthInTimezone("Asia/Kolkata");

    await userA.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({
        type: "income",
        title: "A Income",
        amount: "5000.00",
        category: "Salary",
        date: `${currentMonth}-01`
      });

    const rejectedQuery = await userB.agent.get(`/api/dashboard?userId=${userA.user.id}`);
    assert.equal(rejectedQuery.status, 400);
    assert.equal(rejectedQuery.body.error.code, "VALIDATION_ERROR");

    const resB = await userB.agent.get("/api/dashboard");
    assert.equal(resB.status, 200);
    assert.equal(resB.body.summary.totalIncome, "0.00");
    assert.equal(resB.body.summary.transactionCount, 0);
    assert.deepEqual(resB.body.recentTransactions, []);

    // Income-only account (userA) has empty expenseByCategory and positive balance
    const resA = await userA.agent.get("/api/dashboard");
    assert.equal(resA.status, 200);
    assert.equal(resA.body.summary.totalIncome, "5000.00");
    assert.equal(resA.body.summary.totalExpenses, "0.00");
    assert.equal(resA.body.summary.balance, "5000.00");
    assert.deepEqual(resA.body.expenseByCategory, []);
  });
});
