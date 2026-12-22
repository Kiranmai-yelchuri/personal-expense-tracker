import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";
import { getAnalyticsData } from "../src/services/analytics.service.js";
import { getCurrentMonthInTimezone } from "../src/utils/dates.js";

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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@analyticstest.local`;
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

describe("Phase 17 Analytics REST API & Service", () => {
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

  it("enforces auth, strict query validation, and default current_month period", async () => {
    assert.equal((await request(app).get("/api/analytics")).status, 401);

    const { agent } = await createVerifiedAgent("validate");
    const currentMonth = getCurrentMonthInTimezone("Asia/Kolkata");

    const defRes = await agent.get("/api/analytics");
    assert.equal(defRes.status, 200);
    assert.equal(defRes.headers["cache-control"], "no-store");
    assert.equal(defRes.body.period.type, "current_month");
    assert.equal(defRes.body.period.from.slice(0, 7), currentMonth);
    assert.equal(defRes.body.summary.savingsRate, null);
    assert.deepEqual(defRes.body.insights, {
      highestCategory: null,
      highestExpense: null,
      totalTransactionCount: 0,
      averageExpense: null
    });

    const invalidQueries = [
      "/api/analytics?period=weekly",
      "/api/analytics?period=custom",
      "/api/analytics?period=custom&from=2026-12-01",
      "/api/analytics?period=custom&from=2026-12-10&to=2026-12-01",
      "/api/analytics?period=custom&from=2025-02-29&to=2025-03-01",
      "/api/analytics?period=current_month&from=2026-12-01&to=2026-12-05",
      "/api/analytics?period=all_time&extra=1",
      `/api/analytics?userId=${crypto.randomUUID()}`
    ];

    for (const url of invalidQueries) {
      const res = await agent.get(url);
      assert.equal(res.status, 400, `Expected 400 for ${url}`);
      assert.equal(res.body.error.code, "VALIDATION_ERROR");
    }
  });

  it("calculates exact summary, category, monthly, daily/monthly trend, payment methods, and insights", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("metrics");

    const txs = [
      { type: "income", title: "Salary", amount: "10000.00", category: "Salary", date: "2024-02-01", paymentMethod: "Bank Transfer" },
      { type: "expense", title: "Leap Rent", amount: "3000.00", category: "Bills", date: "2024-02-29", paymentMethod: "UPI" },
      { type: "expense", title: "Groceries", amount: "1500.50", category: "Food", date: "2024-02-15", paymentMethod: null },
      { type: "expense", title: "Dining", amount: "500.50", category: "Food", date: "2024-02-20", paymentMethod: "Cash" },
      // Outside Feb 2024 (March 1)
      { type: "expense", title: "March Coffee", amount: "100.00", category: "Food", date: "2024-03-01", paymentMethod: "Cash" }
    ];

    for (const tx of txs) {
      const res = await agent.post("/api/transactions").set("X-CSRF-Token", csrfToken).send(tx);
      assert.equal(res.status, 201);
    }

    // Leap-year February custom range (<= 31 days -> daily trend)
    const febRes = await agent.get("/api/analytics?period=custom&from=2024-02-01&to=2024-02-29");
    assert.equal(febRes.status, 200);
    assert.deepEqual(febRes.body.summary, {
      totalIncome: "10000.00",
      totalExpenses: "5001.00",
      netSavings: "4999.00",
      savingsRate: 50,
      transactionCount: 4,
      expenseCount: 3
    });
    assert.deepEqual(febRes.body.expenseByCategory, [
      { category: "Bills", amount: "3000.00" },
      { category: "Food", amount: "2001.00" }
    ]);
    assert.deepEqual(febRes.body.paymentMethodBreakdown, [
      { paymentMethod: "UPI", amount: "3000.00" },
      { paymentMethod: "Not specified", amount: "1500.50" },
      { paymentMethod: "Cash", amount: "500.50" }
    ]);
    assert.equal(febRes.body.spendingTrend.granularity, "day");
    assert.equal(febRes.body.spendingTrend.points.length, 29);
    assert.equal(febRes.body.spendingTrend.points[28].date, "2024-02-29");
    assert.equal(febRes.body.spendingTrend.points[28].amount, "3000.00");
    assert.equal(febRes.body.insights.highestCategory.category, "Bills");
    assert.equal(febRes.body.insights.highestExpense.title, "Leap Rent");
    assert.equal(febRes.body.insights.totalTransactionCount, 4);
    assert.equal(febRes.body.insights.averageExpense, "1667.00");

    // Multi-month custom range (> 31 days -> monthly trend, partial-month boundary)
    const spanRes = await agent.get("/api/analytics?period=custom&from=2024-02-15&to=2024-03-20");
    assert.equal(spanRes.status, 200);
    assert.equal(spanRes.body.spendingTrend.granularity, "month");
    assert.deepEqual(spanRes.body.spendingTrend.points, [
      { month: "2024-02", amount: "5001.00" },
      { month: "2024-03", amount: "100.00" }
    ]);
    assert.deepEqual(spanRes.body.monthlyOverview, [
      { month: "2024-02", income: "0.00", expenses: "5001.00" },
      { month: "2024-03", income: "0.00", expenses: "100.00" }
    ]);

    // All-time period derives min/max from user history
    const allRes = await agent.get("/api/analytics?period=all_time");
    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.period.from, "2024-02-01");
    assert.equal(allRes.body.period.to, "2024-03-01");
    assert.equal(allRes.body.summary.transactionCount, 5);
  });

  it("handles zero-income negative savings, zero-expense, preset periods, timezone boundaries, and account isolation", async () => {
    const userA = await createVerifiedAgent("usera");
    const userB = await createVerifiedAgent("userb");

    await userA.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({
        type: "expense",
        title: "Dec Expense",
        amount: "200.00",
        category: "Travel",
        date: "2025-12-31"
      });

    // Zero-income -> savingsRate null, negative netSavings
    const aRes = await userA.agent.get("/api/analytics?period=custom&from=2025-12-01&to=2026-01-31");
    assert.equal(aRes.status, 200);
    assert.equal(aRes.body.summary.netSavings, "-200.00");
    assert.equal(aRes.body.summary.savingsRate, null);
    assert.equal(aRes.body.monthlyOverview.length, 2);
    assert.equal(aRes.body.monthlyOverview[0].month, "2025-12");
    assert.equal(aRes.body.monthlyOverview[1].month, "2026-01");

    // User B is completely isolated
    const bRes = await userB.agent.get("/api/analytics?period=all_time");
    assert.equal(bRes.status, 200);
    assert.equal(bRes.body.summary.transactionCount, 0);
    assert.equal(bRes.body.period.from, null);
    assert.equal(bRes.body.period.to, null);

    // Preset periods & Asia/Kolkata midnight boundary
    const istNow = new Date("2026-12-31T19:00:00.000Z"); // 2027-01-01 00:30 IST
    const last3 = await getAnalyticsData(
      userA.user.id,
      { period: "last_3_months" },
      { prisma, businessTimezone: "Asia/Kolkata", now: istNow }
    );
    assert.equal(last3.period.from, "2026-11-01");
    assert.equal(last3.period.to, "2027-01-31");

    const last6 = await getAnalyticsData(
      userA.user.id,
      { period: "last_6_months" },
      { prisma, businessTimezone: "Asia/Kolkata", now: istNow }
    );
    assert.equal(last6.period.from, "2026-08-01");
    assert.equal(last6.period.to, "2027-01-31");

    // Zero-expense (income-only) & multi-year bounded monthly trend (> 31 days)
    await userB.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userB.csrfToken)
      .send({
        type: "income",
        title: "Only Income",
        amount: "1200.00",
        category: "Salary",
        date: "2020-01-15"
      });
    const incOnly = await userB.agent.get("/api/analytics?period=custom&from=2020-01-01&to=2026-12-09");
    assert.equal(incOnly.status, 200);
    assert.equal(incOnly.body.summary.totalIncome, "1200.00");
    assert.equal(incOnly.body.summary.totalExpenses, "0.00");
    assert.equal(incOnly.body.summary.expenseCount, 0);
    assert.equal(incOnly.body.insights.averageExpense, null);
    assert.equal(incOnly.body.insights.highestCategory, null);
    assert.equal(incOnly.body.insights.highestExpense, null);
    assert.deepEqual(incOnly.body.spendingTrend.points, []);
    assert.equal(incOnly.body.monthlyOverview.length, 84);
  });
});
