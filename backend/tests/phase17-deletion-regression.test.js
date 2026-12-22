import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";
import { getDashboardData } from "../src/services/dashboard.service.js";
import { getAnalyticsData } from "../src/services/analytics.service.js";

const require = createRequire(import.meta.url);
const paginationHelper = require("../../frontend/js/pagination.js");
const financialState = require("../../frontend/js/financial-state.js");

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
const DEC_2026_NOW = new Date("2026-12-09T12:00:00.000Z");

const DETERMINISTIC_FIXTURE = [
  { date: "2026-12-01", title: "Dec Salary", type: "income", category: "Salary", amountPaise: 2500000n, paymentMethod: "Bank Transfer" },
  { date: "2026-12-02", title: "Groceries", type: "expense", category: "Food", amountPaise: 100000n, paymentMethod: "Cash" },
  { date: "2026-12-03", title: "Restaurant", type: "expense", category: "Food", amountPaise: 65075n, paymentMethod: "UPI" },
  { date: "2026-12-04", title: "Bus Fare", type: "expense", category: "Travel", amountPaise: 20000n, paymentMethod: "UPI" },
  { date: "2026-12-05", title: "Electricity Bill", type: "expense", category: "Bills", amountPaise: 150000n, paymentMethod: null },
  { date: "2026-12-06", title: "Medicines", type: "expense", category: "Health", amountPaise: 30000n, paymentMethod: "Debit Card" },
  { date: "2026-12-07", title: "Course Fee", type: "expense", category: "Education", amountPaise: 25000n, paymentMethod: "UPI" },
  { date: "2026-12-08", title: "Stationery", type: "expense", category: "Shopping", amountPaise: 15000n, paymentMethod: "Credit Card" },
  { date: "2026-12-09", title: "Movie Ticket", type: "expense", category: "Entertainment", amountPaise: 9900n, paymentMethod: "Cash" },
  { date: "2026-11-15", title: "Nov Bonus", type: "income", category: "Other", amountPaise: 500000n, paymentMethod: "Bank Transfer" },
  { date: "2026-09-10", title: "Sep Trip", type: "expense", category: "Travel", amountPaise: 40000n, paymentMethod: "Cash" }
];

function uniqueEmail(prefix) {
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@delreg.local`;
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

describe("Phase 17 Transaction Deletion Regression", () => {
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
    const password = "DelRegPassword@123";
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

  async function loginAgent(email, password) {
    const agent = request.agent(app);
    const csrfRes = await agent.get("/api/auth/csrf");
    const loginRes = await agent
      .post("/api/auth/login")
      .set("X-CSRF-Token", csrfRes.body.csrfToken)
      .send({ email, password });
    assert.equal(loginRes.status, 200);
    const authedCsrf = (await agent.get("/api/auth/csrf")).body.csrfToken;
    return { agent, csrfToken: authedCsrf };
  }

  async function seedDeterministicFixture(userId) {
    await prisma.transaction.createMany({
      data: DETERMINISTIC_FIXTURE.map((tx) => ({
        userId,
        type: tx.type,
        title: tx.title,
        amountPaise: tx.amountPaise,
        category: tx.category,
        date: new Date(`${tx.date}T00:00:00.000Z`),
        paymentMethod: tx.paymentMethod
      }))
    });
  }

  function assertBaselineDec2026AndAllTime(dash, decAnalytics, allTimeAnalytics) {
    assert.deepEqual(dash.summary, {
      totalIncome: "25000.00",
      totalExpenses: "4149.75",
      balance: "20850.25",
      transactionCount: 9
    });
    assert.equal(dash.recentTransactions.length, 5);
    assert.deepEqual(
      dash.recentTransactions.map((t) => t.title),
      ["Movie Ticket", "Stationery", "Course Fee", "Medicines", "Electricity Bill"]
    );

    assert.deepEqual(decAnalytics.summary, {
      totalIncome: "25000.00",
      totalExpenses: "4149.75",
      netSavings: "20850.25",
      savingsRate: 83.4,
      transactionCount: 9,
      expenseCount: 8
    });
    assert.equal(decAnalytics.insights.averageExpense, "518.72");
    assert.deepEqual(decAnalytics.insights.highestCategory, {
      category: "Food",
      amount: "1650.75"
    });
    assert.equal(decAnalytics.insights.highestExpense.title, "Electricity Bill");
    assert.equal(decAnalytics.insights.highestExpense.amount, "1500.00");

    const upiEntry = decAnalytics.paymentMethodBreakdown.find((p) => p.paymentMethod === "UPI");
    assert.equal(upiEntry?.amount, "1100.75");

    const dec9Point = decAnalytics.spendingTrend.points.find((p) => p.date === "2026-12-09");
    assert.equal(dec9Point?.amount, "99.00");

    assert.deepEqual(allTimeAnalytics.summary, {
      totalIncome: "30000.00",
      totalExpenses: "4549.75",
      netSavings: "25450.25",
      savingsRate: 84.8,
      transactionCount: 11,
      expenseCount: 9
    });
    assert.equal(allTimeAnalytics.insights.averageExpense, "505.53");
  }

  it("restores exact December 2026 and All Time calculations after creating and deleting an expense", async () => {
    const acc = await createVerifiedUser("expdel");
    await seedDeterministicFixture(acc.user.id);
    const { agent, csrfToken } = await loginAgent(acc.email, acc.password);

    // Baseline check
    const baseDash = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    const baseDec = await getAnalyticsData(acc.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    const baseAll = await getAnalyticsData(acc.user.id, { period: "all_time" }, { prisma, now: DEC_2026_NOW });
    assertBaselineDec2026AndAllTime(baseDash, baseDec, baseAll);

    // Create temporary 500.00 Food UPI expense on 2026-12-09
    const createRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: "Phase 17 Deletion Regression",
        type: "expense",
        category: "Food",
        amount: "500.00",
        date: "2026-12-09",
        paymentMethod: "UPI"
      });
    assert.equal(createRes.status, 201);
    const createdId = createRes.body.transaction.id;

    // Verify intermediate December & All Time values
    const midDec = await getAnalyticsData(acc.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    assert.deepEqual(midDec.summary, {
      totalIncome: "25000.00",
      totalExpenses: "4649.75",
      netSavings: "20350.25",
      savingsRate: 81.4,
      transactionCount: 10,
      expenseCount: 9
    });
    assert.equal(midDec.insights.averageExpense, "516.64");
    assert.equal(midDec.expenseByCategory.find((c) => c.category === "Food")?.amount, "2150.75");
    assert.equal(midDec.paymentMethodBreakdown.find((p) => p.paymentMethod === "UPI")?.amount, "1600.75");

    const midAll = await getAnalyticsData(acc.user.id, { period: "all_time" }, { prisma, now: DEC_2026_NOW });
    assert.deepEqual(midAll.summary, {
      totalIncome: "30000.00",
      totalExpenses: "5049.75",
      netSavings: "24950.25",
      savingsRate: 83.2,
      transactionCount: 12,
      expenseCount: 10
    });
    assert.equal(midAll.insights.averageExpense, "504.98");

    // Delete through actual API
    const delRes = await agent
      .delete(`/api/transactions/${createdId}`)
      .set("X-CSRF-Token", csrfToken);
    assert.equal(delRes.status, 204);

    // Verify gone from DB and GET returns 404
    const dbRow = await prisma.transaction.findUnique({ where: { id: createdId } });
    assert.equal(dbRow, null);
    const getDeletedRes = await agent.get(`/api/transactions/${createdId}`);
    assert.equal(getDeletedRes.status, 404);

    // Verify exact restoration of baseline
    const afterDash = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    const afterDec = await getAnalyticsData(acc.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    const afterAll = await getAnalyticsData(acc.user.id, { period: "all_time" }, { prisma, now: DEC_2026_NOW });
    assertBaselineDec2026AndAllTime(afterDash, afterDec, afterAll);
  });

  it("handles income, previous-month, highest-expense, category-removal, and budget-spending deletions accurately", async () => {
    const acc = await createVerifiedUser("multi");
    await seedDeterministicFixture(acc.user.id);
    const { agent, csrfToken } = await loginAgent(acc.email, acc.password);

    // 1. Income deletion
    const incRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: "Temp Income",
        type: "income",
        category: "Freelance",
        amount: "1000.00",
        date: "2026-12-09",
        paymentMethod: "Bank Transfer"
      });
    assert.equal(incRes.status, 201);
    const incDash = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    assert.equal(incDash.summary.totalIncome, "26000.00");
    assert.equal(incDash.summary.totalExpenses, "4149.75");
    assert.equal(incDash.summary.balance, "21850.25");
    assert.equal((await agent.delete(`/api/transactions/${incRes.body.transaction.id}`).set("X-CSRF-Token", csrfToken)).status, 204);
    const restoredDash1 = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    assert.equal(restoredDash1.summary.totalIncome, "25000.00");
    assert.equal(restoredDash1.summary.balance, "20850.25");

    // 2. Previous-month (November) deletion
    const novRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: "Temp Nov Expense",
        type: "expense",
        category: "Travel",
        amount: "500.00",
        date: "2026-11-20",
        paymentMethod: "Cash"
      });
    assert.equal(novRes.status, 201);
    const novDash = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    assert.equal(novDash.summary.totalExpenses, "4149.75");
    assert.deepEqual(novDash.monthlyOverview.find((m) => m.month === "2026-11"), {
      month: "2026-11",
      income: "5000.00",
      expenses: "500.00"
    });
    assert.equal((await agent.delete(`/api/transactions/${novRes.body.transaction.id}`).set("X-CSRF-Token", csrfToken)).status, 204);
    const afterNovDash = await getDashboardData(acc.user.id, { prisma, now: DEC_2026_NOW });
    assert.deepEqual(afterNovDash.monthlyOverview.find((m) => m.month === "2026-11"), {
      month: "2026-11",
      income: "5000.00",
      expenses: "0.00"
    });

    // 3. Highest expense & category removal (Other has 0 expenses in Dec)
    const highRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: "Laptop Repair",
        type: "expense",
        category: "Other",
        amount: "2500.00",
        date: "2026-12-09",
        paymentMethod: "UPI"
      });
    assert.equal(highRes.status, 201);
    const highDec = await getAnalyticsData(acc.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    assert.equal(highDec.insights.highestExpense.title, "Laptop Repair");
    assert.equal(highDec.insights.highestExpense.amount, "2500.00");
    assert.ok(highDec.expenseByCategory.some((c) => c.category === "Other"));

    assert.equal((await agent.delete(`/api/transactions/${highRes.body.transaction.id}`).set("X-CSRF-Token", csrfToken)).status, 204);
    const afterHighDec = await getAnalyticsData(acc.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    assert.equal(afterHighDec.insights.highestExpense.title, "Electricity Bill");
    assert.equal(afterHighDec.insights.highestExpense.amount, "1500.00");
    assert.equal(afterHighDec.expenseByCategory.some((c) => c.category === "Other"), false);

    // 4. Budget spending restoration
    const budgetRes = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2026-12", amount: "5000.00" });
    assert.equal(budgetRes.status, 201);
    const budgetId = budgetRes.body.budget.id;
    assert.equal(budgetRes.body.budget.spent, "1650.75");
    assert.equal(budgetRes.body.budget.remaining, "3349.25");

    const foodTxRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        title: "Temp Food",
        type: "expense",
        category: "Food",
        amount: "500.00",
        date: "2026-12-09"
      });
    assert.equal(foodTxRes.status, 201);

    const midBudgets = await agent.get("/api/budgets?month=2026-12");
    assert.equal(midBudgets.status, 200);
    assert.equal(midBudgets.body.budgets[0].spent, "2150.75");
    assert.equal(midBudgets.body.budgets[0].remaining, "2849.25");

    assert.equal((await agent.delete(`/api/transactions/${foodTxRes.body.transaction.id}`).set("X-CSRF-Token", csrfToken)).status, 204);
    const afterBudgets = await agent.get("/api/budgets?month=2026-12");
    assert.equal(afterBudgets.status, 200);
    assert.equal(afterBudgets.body.budgets[0].spent, "1650.75");
    assert.equal(afterBudgets.body.budgets[0].remaining, "3349.25");
    assert.equal((await agent.delete(`/api/budgets/${budgetId}`).set("X-CSRF-Token", csrfToken)).status, 204);
  });

  it("handles last-transaction deletion and last-page pagination deletion cleanly", async () => {
    // 1. Last transaction deletion
    const solo = await createVerifiedUser("solo");
    const soloAuth = await loginAgent(solo.email, solo.password);
    const soloTx = await soloAuth.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", soloAuth.csrfToken)
      .send({
        title: "Only Expense",
        type: "expense",
        category: "Food",
        amount: "123.45",
        date: "2026-12-09"
      });
    assert.equal(soloTx.status, 201);
    assert.equal((await soloAuth.agent.delete(`/api/transactions/${soloTx.body.transaction.id}`).set("X-CSRF-Token", soloAuth.csrfToken)).status, 204);

    const emptyDash = await getDashboardData(solo.user.id, { prisma, now: DEC_2026_NOW });
    assert.deepEqual(emptyDash.summary, {
      totalIncome: "0.00",
      totalExpenses: "0.00",
      balance: "0.00",
      transactionCount: 0
    });
    assert.deepEqual(emptyDash.expenseByCategory, []);
    assert.deepEqual(emptyDash.recentTransactions, []);

    const emptyAnalytics = await getAnalyticsData(solo.user.id, { period: "current_month" }, { prisma, now: DEC_2026_NOW });
    assert.deepEqual(emptyAnalytics.summary, {
      totalIncome: "0.00",
      totalExpenses: "0.00",
      netSavings: "0.00",
      savingsRate: null,
      transactionCount: 0,
      expenseCount: 0
    });
    assert.equal(emptyAnalytics.insights.averageExpense, null);
    assert.deepEqual(emptyAnalytics.expenseByCategory, []);

    // 2. Last-page pagination deletion (11 items -> page 2 has 1 item -> delete -> resolves to page 1)
    const paged = await createVerifiedUser("paged");
    await seedDeterministicFixture(paged.user.id);
    const pagedAuth = await loginAgent(paged.email, paged.password);

    const page2 = await pagedAuth.agent.get("/api/transactions?page=2");
    assert.equal(page2.status, 200);
    assert.equal(page2.body.transactions.length, 1);
    assert.equal(page2.body.pagination.totalItems, 11);

    const lastId = page2.body.transactions[0].id;
    assert.equal((await pagedAuth.agent.delete(`/api/transactions/${lastId}`).set("X-CSRF-Token", pagedAuth.csrfToken)).status, 204);

    const nextPage = paginationHelper.resolvePageAfterDelete({
      currentPage: 2,
      itemsOnPageBeforeDelete: 1,
      totalItemsBeforeDelete: 11
    });
    assert.equal(nextPage, 1);

    const page1 = await pagedAuth.agent.get(`/api/transactions?page=${nextPage}`);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.transactions.length, 10);
    assert.equal(page1.body.pagination.totalItems, 10);
    assert.equal(page1.body.pagination.totalPages, 1);

    // FinancialStore invalidation check
    const store = financialState.createFinancialStore("2026-12");
    store.getDashboardState().isStale = false;
    store.getAnalyticsState().isStale = false;
    store.invalidateAggregates();
    assert.equal(store.getDashboardState().isStale, true);
    assert.equal(store.getAnalyticsState().isStale, true);
  });
});
