import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";
import {
  isValidBudgetMonthString,
  getCurrentMonthInTimezone,
  parseMonthToUtcStart,
  getNextMonthUtcStart,
  formatMonthOnly
} from "../src/utils/dates.js";
import {
  calculateBudgetStatus,
  calculateUsagePercentageString,
  computeBudgetDerivedValues
} from "../src/utils/budget-calculations.js";
import { BUDGET_CATEGORIES, BUDGET_STATUSES } from "../src/config/budgets.js";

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
  return `${prefix.toLowerCase()}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@budgettest.local`;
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

describe("Phase 15 Budget Utilities", () => {
  it("validates calendar months, bounds, leap-year UTC starts, and timezone current month", () => {
    assert.equal(isValidBudgetMonthString("2026-01"), true);
    assert.equal(isValidBudgetMonthString("1970-01"), true);
    assert.equal(isValidBudgetMonthString("2100-12"), true);

    for (const invalid of ["2026-00", "2026-13", "1969-12", "2101-01", "2026-1", "2026-12-01", "abc"]) {
      assert.equal(isValidBudgetMonthString(invalid), false);
    }

    const decStart = parseMonthToUtcStart("2025-12");
    const janStart = getNextMonthUtcStart("2025-12");
    assert.equal(decStart.toISOString(), "2025-12-01T00:00:00.000Z");
    assert.equal(janStart.toISOString(), "2026-01-01T00:00:00.000Z");
    assert.equal(formatMonthOnly(decStart), "2025-12");

    // 2026-12-31 19:00 UTC is 2027-01-01 00:30 IST
    const utcNewYearBoundary = new Date("2026-12-31T19:00:00.000Z");
    assert.equal(getCurrentMonthInTimezone("Asia/Kolkata", utcNewYearBoundary), "2027-01");
  });

  it("computes exact BigInt paise status thresholds and half-up uncapped percentages", () => {
    assert.equal(calculateBudgetStatus(7999n, 10000n), BUDGET_STATUSES.WITHIN);
    assert.equal(calculateBudgetStatus(8000n, 10000n), BUDGET_STATUSES.APPROACHING);
    assert.equal(calculateBudgetStatus(9999n, 10000n), BUDGET_STATUSES.APPROACHING);
    assert.equal(calculateBudgetStatus(10000n, 10000n), BUDGET_STATUSES.EXHAUSTED);
    assert.equal(calculateBudgetStatus(10001n, 10000n), BUDGET_STATUSES.OVER);

    // Exact BigInt threshold even if percentage rounds to 80.00%
    // 79999n / 100000n = 79.999% -> rounds to "80.00", but status MUST still be "within"
    const justBelow80 = computeBudgetDerivedValues(100000n, 79999n);
    assert.equal(justBelow80.usagePercentage, "80.00");
    assert.equal(justBelow80.status, BUDGET_STATUSES.WITHIN);

    // Half-up rounding checks
    assert.equal(calculateUsagePercentageString(1n, 3n), "33.33");
    assert.equal(calculateUsagePercentageString(2n, 3n), "66.67");
    assert.equal(calculateUsagePercentageString(1n, 20000n), "0.01");
    assert.equal(calculateUsagePercentageString(12000n, 10000n), "120.00");
    assert.equal(calculateUsagePercentageString(0n, 10000n), "0.00");
  });
});

describe("Phase 15 Budget REST APIs", () => {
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

  it("enforces authentication and CSRF across all five budget endpoints", async () => {
    const fakeId = crypto.randomUUID();
    assert.equal((await request(app).get("/api/budgets")).status, 401);
    assert.equal((await request(app).post("/api/budgets").send({})).status, 401);
    assert.equal((await request(app).get(`/api/budgets/${fakeId}`)).status, 401);
    assert.equal((await request(app).patch(`/api/budgets/${fakeId}`).send({})).status, 401);
    assert.equal((await request(app).delete(`/api/budgets/${fakeId}`)).status, 401);

    const { agent, csrfToken } = await createVerifiedAgent("csrf");

    const noCsrfPost = await agent.post("/api/budgets").send({
      category: "Food",
      month: "2026-05",
      amount: "500.00"
    });
    assert.equal(noCsrfPost.status, 403);

    const createRes = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({
        category: "Food",
        month: "2026-05",
        amount: "500.00"
      });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers["cache-control"], "no-store");
    assert.equal(createRes.headers.location, `/api/budgets/${createRes.body.budget.id}`);

    const budgetId = createRes.body.budget.id;

    const noCsrfPatch = await agent.patch(`/api/budgets/${budgetId}`).send({ amount: "600.00" });
    assert.equal(noCsrfPatch.status, 403);

    const noCsrfDelete = await agent.delete(`/api/budgets/${budgetId}`);
    assert.equal(noCsrfDelete.status, 403);
  });

  it("validates budget payloads, rejects duplicates with 409, and handles concurrent duplicate creation", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("validation");

    const invalidCases = [
      { category: "Salary", month: "2026-05", amount: "1000.00" },
      { category: "Freelance", month: "2026-05", amount: "1000.00" },
      { category: "Food", month: "2026-13", amount: "1000.00" },
      { category: "Food", month: "2026-00", amount: "1000.00" },
      { category: "Food", month: "1969-12", amount: "1000.00" },
      { category: "Food", month: "2101-01", amount: "1000.00" },
      { category: "Food", month: "2026-05-01", amount: "1000.00" },
      { category: "Food", month: "2026-05", amount: "0" },
      { category: "Food", month: "2026-05", amount: "-10.00" },
      { category: "Food", month: "2026-05", amount: "10.123" },
      { category: "Food", month: "2026-05", amount: 1000 },
      { category: "Food", month: "2026-05", amount: "1000.00", userId: crypto.randomUUID() }
    ];

    for (const payload of invalidCases) {
      const res = await agent
        .post("/api/budgets")
        .set("X-CSRF-Token", csrfToken)
        .send(payload);
      assert.equal(res.status, 400, `Expected 400 for payload ${JSON.stringify(payload)}`);
      assert.equal(res.body.error.code, "VALIDATION_ERROR");
    }

    const first = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2026-05", amount: "1000.00" });
    assert.equal(first.status, 201);

    const dup = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2026-05", amount: "2000.00" });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, "BUDGET_ALREADY_EXISTS");

    // Concurrent duplicate requests for Travel 2026-05
    const [r1, r2] = await Promise.all([
      agent
        .post("/api/budgets")
        .set("X-CSRF-Token", csrfToken)
        .send({ category: "Travel", month: "2026-05", amount: "500.00" }),
      agent
        .post("/api/budgets")
        .set("X-CSRF-Token", csrfToken)
        .send({ category: "Travel", month: "2026-05", amount: "700.00" })
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
  });

  it("lists budgets in canonical category order with exact monthly summary and date boundaries", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("summary");
    const currentMonth = getCurrentMonthInTimezone("Asia/Kolkata");

    // Empty month default check
    const emptyRes = await agent.get("/api/budgets");
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.headers["cache-control"], "no-store");
    assert.equal(emptyRes.body.month, currentMonth);
    assert.deepEqual(emptyRes.body.budgets, []);
    assert.deepEqual(emptyRes.body.summary, {
      totalBudget: "0.00",
      totalSpent: "0.00",
      totalRemaining: "0.00",
      totalExceeded: "0.00",
      budgetCount: 0,
      statusCounts: {
        within: 0,
        approaching: 0,
        exhausted: 0,
        over: 0
      }
    });

    // Create budgets in reverse order to verify canonical EXPENSE_CATEGORIES ordering
    const toCreate = [
      { category: "Other", month: "2024-02", amount: "100.00" },
      { category: "Bills", month: "2024-02", amount: "100.00" },
      { category: "Travel", month: "2024-02", amount: "100.00" },
      { category: "Food", month: "2024-02", amount: "100.00" }
    ];
    for (const item of toCreate) {
      const res = await agent.post("/api/budgets").set("X-CSRF-Token", csrfToken).send(item);
      assert.equal(res.status, 201);
    }

    // Create transactions in leap-year 2024-02 + boundary 2024-03-01 + income in Other
    const txs = [
      // Food: 50.00 on 2024-02-29 (leap day!) -> within (50%)
      { type: "expense", title: "Leap food", amount: "50.00", category: "Food", date: "2024-02-29" },
      // Travel: 80.00 -> approaching (80%)
      { type: "expense", title: "Bus", amount: "80.00", category: "Travel", date: "2024-02-15" },
      // Bills: 100.00 -> exhausted (100%)
      { type: "expense", title: "Internet", amount: "100.00", category: "Bills", date: "2024-02-01" },
      // Other: 120.00 -> over (120%, exceeded 20.00)
      { type: "expense", title: "Misc", amount: "120.00", category: "Other", date: "2024-02-10" },
      // Income in Other -> must NOT count toward Other budget spent
      { type: "income", title: "Refund", amount: "500.00", category: "Other", date: "2024-02-12" },
      // Next month boundary 2024-03-01 -> must NOT count toward 2024-02
      { type: "expense", title: "March food", amount: "99.00", category: "Food", date: "2024-03-01" }
    ];
    for (const tx of txs) {
      const res = await agent.post("/api/transactions").set("X-CSRF-Token", csrfToken).send(tx);
      assert.equal(res.status, 201);
    }

    const listRes = await agent.get("/api/budgets?month=2024-02");
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.month, "2024-02");
    assert.deepEqual(
      listRes.body.budgets.map((b) => b.category),
      ["Food", "Travel", "Bills", "Other"]
    );

    const [food, travel, bills, other] = listRes.body.budgets;
    assert.equal(food.status, "within");
    assert.equal(food.spent, "50.00");
    assert.equal(food.remaining, "50.00");
    assert.equal(food.exceeded, "0.00");
    assert.equal(food.usagePercentage, "50.00");

    assert.equal(travel.status, "approaching");
    assert.equal(travel.spent, "80.00");
    assert.equal(travel.remaining, "20.00");
    assert.equal(travel.usagePercentage, "80.00");

    assert.equal(bills.status, "exhausted");
    assert.equal(bills.spent, "100.00");
    assert.equal(bills.remaining, "0.00");
    assert.equal(bills.usagePercentage, "100.00");

    assert.equal(other.status, "over");
    assert.equal(other.spent, "120.00");
    assert.equal(other.remaining, "0.00");
    assert.equal(other.exceeded, "20.00");
    assert.equal(other.usagePercentage, "120.00");

    // totalRemaining = 50 + 20 + 0 + 0 = 70.00 (no offsetting by Other's 20.00 overspend)
    assert.deepEqual(listRes.body.summary, {
      totalBudget: "400.00",
      totalSpent: "350.00",
      totalRemaining: "70.00",
      totalExceeded: "20.00",
      budgetCount: 4,
      statusCounts: {
        within: 1,
        approaching: 1,
        exhausted: 1,
        over: 1
      }
    });

    // Verify Dec -> Jan year rollover boundary
    const decBudget = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2025-12", amount: "200.00" });
    assert.equal(decBudget.status, 201);

    await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "NYE", amount: "45.00", category: "Food", date: "2025-12-31" });
    await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "NYD", amount: "75.00", category: "Food", date: "2026-01-01" });

    const decGet = await agent.get(`/api/budgets/${decBudget.body.budget.id}`);
    assert.equal(decGet.status, 200);
    assert.equal(decGet.body.budget.spent, "45.00");
  });

  it("supports get, amount-only patch, delete, and all transaction-budget consistency scenarios", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("consistency");

    const foodBudgetRes = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2026-06", amount: "100.00" });
    assert.equal(foodBudgetRes.status, 201);
    const foodBudgetId = foodBudgetRes.body.budget.id;

    const travelBudgetRes = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Travel", month: "2026-06", amount: "100.00" });
    assert.equal(travelBudgetRes.status, 201);
    const travelBudgetId = travelBudgetRes.body.budget.id;

    // PATCH rejects category, month, or unknown fields
    const badPatch = await agent
      .patch(`/api/budgets/${foodBudgetId}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ amount: "150.00", category: "Travel" });
    assert.equal(badPatch.status, 400);

    // 1. Create expense -> spent increases
    const tx1 = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "Lunch", amount: "80.00", category: "Food", date: "2026-06-10" });
    assert.equal(tx1.status, 201);
    const tx1Id = tx1.body.transaction.id;

    let food = (await agent.get(`/api/budgets/${foodBudgetId}`)).body.budget;
    assert.equal(food.spent, "80.00");
    assert.equal(food.status, "approaching");

    // 2. Unbudgeted category & different month & income ignored
    await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "Book", amount: "50.00", category: "Education", date: "2026-06-10" });
    await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "July Lunch", amount: "50.00", category: "Food", date: "2026-07-01" });

    food = (await agent.get(`/api/budgets/${foodBudgetId}`)).body.budget;
    assert.equal(food.spent, "80.00");

    // 3. Update transaction amount -> over
    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ amount: "120.00" });
    food = (await agent.get(`/api/budgets/${foodBudgetId}`)).body.budget;
    assert.equal(food.spent, "120.00");
    assert.equal(food.status, "over");
    assert.equal(food.exceeded, "20.00");

    // 4. PATCH budget amount -> recalculates remaining & status
    const patchRes = await agent
      .patch(`/api/budgets/${foodBudgetId}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ amount: "200.00" });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.budget.amount, "200.00");
    assert.equal(patchRes.body.budget.spent, "120.00");
    assert.equal(patchRes.body.budget.remaining, "80.00");
    assert.equal(patchRes.body.budget.status, "within");

    // 5. Update transaction category Food -> Travel
    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Travel" });
    food = (await agent.get(`/api/budgets/${foodBudgetId}`)).body.budget;
    let travel = (await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget;
    assert.equal(food.spent, "0.00");
    assert.equal(travel.spent, "120.00");

    // 6. Update transaction type expense -> income
    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "income", category: "Other" });
    travel = (await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget;
    assert.equal(travel.spent, "0.00");

    // Switch back to Travel expense, then move date to 2026-07-05
    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", category: "Travel" });
    travel = (await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget;
    assert.equal(travel.spent, "120.00");

    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ date: "2026-07-05" });
    travel = (await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget;
    assert.equal(travel.spent, "0.00");

    // Move back to 2026-06-10 and delete transaction
    await agent
      .patch(`/api/transactions/${tx1Id}`)
      .set("X-CSRF-Token", csrfToken)
      .send({ date: "2026-06-10" });
    assert.equal((await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget.spent, "120.00");

    await agent.delete(`/api/transactions/${tx1Id}`).set("X-CSRF-Token", csrfToken);
    assert.equal((await agent.get(`/api/budgets/${travelBudgetId}`)).body.budget.spent, "0.00");

    // Create a fresh transaction in Food, then delete Food budget -> transaction MUST remain
    const tx2 = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({ type: "expense", title: "Dinner", amount: "40.00", category: "Food", date: "2026-06-15" });
    assert.equal(tx2.status, 201);

    const delRes = await agent
      .delete(`/api/budgets/${foodBudgetId}`)
      .set("X-CSRF-Token", csrfToken);
    assert.equal(delRes.status, 204);

    const getDeleted = await agent.get(`/api/budgets/${foodBudgetId}`);
    assert.equal(getDeleted.status, 404);
    assert.equal(getDeleted.body.error.code, "BUDGET_NOT_FOUND");

    const txStillExists = await agent.get(`/api/transactions/${tx2.body.transaction.id}`);
    assert.equal(txStillExists.status, 200);
    assert.equal(txStillExists.body.transaction.amount, "40.00");
  });

  it("enforces strict cross-account ownership isolation", async () => {
    const userA = await createVerifiedAgent("userA");
    const userB = await createVerifiedAgent("userB");

    const createA = await userA.agent
      .post("/api/budgets")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ category: "Food", month: "2026-08", amount: "500.00" });
    assert.equal(createA.status, 201);
    const budgetAId = createA.body.budget.id;

    await userA.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ type: "expense", title: "A expense", amount: "100.00", category: "Food", date: "2026-08-05" });

    // User B cannot view, patch, or delete User A's budget
    const getB = await userB.agent.get(`/api/budgets/${budgetAId}`);
    assert.equal(getB.status, 404);
    assert.equal(getB.body.error.code, "BUDGET_NOT_FOUND");

    const patchB = await userB.agent
      .patch(`/api/budgets/${budgetAId}`)
      .set("X-CSRF-Token", userB.csrfToken)
      .send({ amount: "999.00" });
    assert.equal(patchB.status, 404);

    const delB = await userB.agent
      .delete(`/api/budgets/${budgetAId}`)
      .set("X-CSRF-Token", userB.csrfToken);
    assert.equal(delB.status, 404);

    // User B can create the same (Food, 2026-08) budget independently and sees 0.00 spent
    const createB = await userB.agent
      .post("/api/budgets")
      .set("X-CSRF-Token", userB.csrfToken)
      .send({ category: "Food", month: "2026-08", amount: "300.00" });
    assert.equal(createB.status, 201);
    assert.equal(createB.body.budget.spent, "0.00");

    const listB = await userB.agent.get("/api/budgets?month=2026-08");
    assert.equal(listB.status, 200);
    assert.equal(listB.body.budgets.length, 1);
    assert.equal(listB.body.budgets[0].id, createB.body.budget.id);
    assert.equal(listB.body.budgets[0].spent, "0.00");
  });

  it("handles concurrent PATCH updates to the same budget safely without 500 errors", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("concurrentbudget");

    const created = await agent
      .post("/api/budgets")
      .set("X-CSRF-Token", csrfToken)
      .send({ category: "Food", month: "2026-09", amount: "500.00" });
    assert.equal(created.status, 201);
    const budgetId = created.body.budget.id;

    const [p1, p2] = await Promise.all([
      agent
        .patch(`/api/budgets/${budgetId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ amount: "800.00" }),
      agent
        .patch(`/api/budgets/${budgetId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ amount: "900.00" })
    ]);

    assert.ok([200, 409].includes(p1.status), `Unexpected status ${p1.status}`);
    assert.ok([200, 409].includes(p2.status), `Unexpected status ${p2.status}`);
    assert.ok(p1.status === 200 || p2.status === 200);

    const finalGet = await agent.get(`/api/budgets/${budgetId}`);
    assert.equal(finalGet.status, 200);
    assert.ok(["800.00", "900.00"].includes(finalGet.body.budget.amount));
  });
});
