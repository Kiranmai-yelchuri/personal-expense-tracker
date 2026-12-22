import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { hashPassword } from "../src/services/password.service.js";
import { resetRateLimiters } from "../src/middleware/rate-limit.middleware.js";
import { parseRupeesToPaise, formatPaiseToRupees } from "../src/utils/money.js";
import {
  isValidDateString,
  getTodayInTimezone,
  isFutureBusinessDate
} from "../src/utils/dates.js";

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
  return `${prefix}.${SUITE_RUN_ID}.${crypto.randomUUID().slice(0, 8)}@txtest.local`;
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

describe("Phase 14 Transaction Utilities", () => {
  it("parses exact decimal strings to BigInt paise and formats back", () => {
    assert.equal(parseRupeesToPaise("100").paise, 10000n);
    assert.equal(parseRupeesToPaise("100.5").paise, 10050n);
    assert.equal(parseRupeesToPaise("100.50").paise, 10050n);
    assert.equal(parseRupeesToPaise("0.01").paise, 1n);

    for (const invalid of ["0", "0.00", "-5", "10.123", "1e5", "₹100", "1,000", "abc", 100]) {
      assert.equal(parseRupeesToPaise(invalid).ok, false);
    }

    assert.equal(formatPaiseToRupees(10050n), "100.50");
    assert.equal(formatPaiseToRupees(-500n), "-5.00");
    assert.equal(formatPaiseToRupees(0n), "0.00");
  });

  it("validates leap years, calendar dates, and Asia/Kolkata midnight boundary", () => {
    assert.equal(isValidDateString("2024-02-29"), true);
    assert.equal(isValidDateString("2025-02-29"), false);
    assert.equal(isValidDateString("2026-12-08T00:00:00Z"), false);

    // 2026-12-08 19:00 UTC is already 2026-12-09 00:30 IST (Asia/Kolkata)
    const utcEvening = new Date("2026-12-08T19:00:00.000Z");
    assert.equal(getTodayInTimezone("Asia/Kolkata", utcEvening), "2026-12-09");
    assert.equal(isFutureBusinessDate("2026-12-09", "Asia/Kolkata", utcEvening), false);
    assert.equal(isFutureBusinessDate("2026-12-10", "Asia/Kolkata", utcEvening), true);
  });
});

describe("Phase 14 Transaction REST APIs", () => {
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

  it("enforces authentication and CSRF across all five transaction endpoints", async () => {
    const fakeId = crypto.randomUUID();
    assert.equal((await request(app).get("/api/transactions")).status, 401);
    assert.equal((await request(app).post("/api/transactions").send({})).status, 401);
    assert.equal((await request(app).get(`/api/transactions/${fakeId}`)).status, 401);
    assert.equal((await request(app).patch(`/api/transactions/${fakeId}`).send({})).status, 401);
    assert.equal((await request(app).delete(`/api/transactions/${fakeId}`)).status, 401);

    const { agent } = await createVerifiedAgent("csrfcheck");

    // Missing CSRF rejected on mutations
    const noCsrfPost = await agent.post("/api/transactions").send({
      type: "expense",
      title: "Test",
      amount: "10.00",
      category: "Food",
      date: "2026-12-01"
    });
    assert.equal(noCsrfPost.status, 403);

    // Invalid Origin rejected
    const badOrigin = await agent
      .post("/api/transactions")
      .set("Origin", "https://evil.example.com")
      .set("X-CSRF-Token", "bad.token")
      .send({});
    assert.equal(badOrigin.status, 403);

    // GET does not require CSRF header
    const listRes = await agent.get("/api/transactions");
    assert.equal(listRes.status, 200);
    assert.equal(listRes.headers["cache-control"], "no-store");
  });

  it("creates income and expense transactions, allows duplicates, and validates inputs strictly", async () => {
    const { user, agent, csrfToken } = await createVerifiedAgent("creator");
    const todayIst = getTodayInTimezone("Asia/Kolkata");

    const createExp = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        type: "expense",
        title: "  Lunch  ",
        amount: "250.50",
        category: "Food",
        date: todayIst,
        paymentMethod: "UPI",
        notes: "Team lunch"
      });
    assert.equal(createExp.status, 201);
    assert.equal(createExp.headers.location, `/api/transactions/${createExp.body.transaction.id}`);
    assert.equal(createExp.body.transaction.title, "Lunch");
    assert.equal(createExp.body.transaction.amount, "250.50");
    assert.equal(createExp.body.transaction.userId, undefined);

    const dbRow = await prisma.transaction.findUnique({
      where: { id: createExp.body.transaction.id }
    });
    assert.equal(dbRow.amountPaise, 25050n);
    assert.equal(dbRow.userId, user.id);

    // Identical duplicate transaction allowed
    const dupExp = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        type: "expense",
        title: "Lunch",
        amount: "250.50",
        category: "Food",
        date: todayIst,
        paymentMethod: "UPI",
        notes: "Team lunch"
      });
    assert.equal(dupExp.status, 201);
    assert.notEqual(dupExp.body.transaction.id, createExp.body.transaction.id);

    // Future date rejected
    const futureRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        type: "income",
        title: "Future Bonus",
        amount: "1000",
        category: "Salary",
        date: "2099-01-01"
      });
    assert.equal(futureRes.status, 400);

    // Category/type mismatch rejected
    const mismatchRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        type: "income",
        title: "Bad Cat",
        amount: "100",
        category: "Food",
        date: "2026-12-01"
      });
    assert.equal(mismatchRes.status, 400);

    // Server-managed field (userId) rejected
    const massAssignRes = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        userId: crypto.randomUUID(),
        type: "income",
        title: "Hack",
        amount: "100",
        category: "Salary",
        date: "2026-12-01"
      });
    assert.equal(massAssignRes.status, 400);
  });

  it("supports pagination (10/page), search, filters, sorting, and exact filtered summaries", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("lister");

    // Empty state
    const emptyRes = await agent.get("/api/transactions");
    assert.equal(emptyRes.status, 200);
    assert.deepEqual(emptyRes.body.pagination, {
      page: 1,
      pageSize: 10,
      totalItems: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false
    });
    assert.deepEqual(emptyRes.body.summary, {
      totalIncome: "0.00",
      totalExpenses: "0.00",
      balance: "0.00",
      transactionCount: 0
    });

    // Seed 12 transactions (2 income, 10 expense)
    const payloads = [
      { type: "income", title: "Salary Dec", amount: "0.10", category: "Salary", date: "2026-12-01", paymentMethod: "Bank Transfer", notes: "100% legit" },
      { type: "income", title: "Freelance Gig", amount: "0.20", category: "Freelance", date: "2026-12-02", paymentMethod: "Not specified" }
    ];
    for (let i = 1; i <= 10; i++) {
      payloads.push({
        type: "expense",
        title: `Expense #${i}`,
        amount: `${i}.00`,
        category: i % 2 === 0 ? "Food" : "Travel",
        date: `2026-11-${String(i).padStart(2, "0")}`,
        paymentMethod: i % 2 === 0 ? "UPI" : "Cash",
        notes: i === 5 ? "Special_note%" : undefined
      });
    }

    for (const p of payloads) {
      const r = await agent.post("/api/transactions").set("X-CSRF-Token", csrfToken).send(p);
      assert.equal(r.status, 201);
    }

    // Page 1 & Page 2
    const p1 = await agent.get("/api/transactions?page=1");
    assert.equal(p1.status, 200);
    assert.equal(p1.body.transactions.length, 10);
    assert.equal(p1.body.pagination.totalItems, 12);
    assert.equal(p1.body.pagination.totalPages, 2);
    assert.equal(p1.body.pagination.hasNextPage, true);
    assert.equal(p1.body.summary.totalIncome, "0.30");
    assert.equal(p1.body.summary.totalExpenses, "55.00");
    assert.equal(p1.body.summary.balance, "-54.70");

    const p2 = await agent.get("/api/transactions?page=2");
    assert.equal(p2.status, 200);
    assert.equal(p2.body.transactions.length, 2);
    assert.equal(p2.body.pagination.hasPreviousPage, true);
    assert.equal(p2.body.pagination.hasNextPage, false);

    // Out-of-range valid page
    const p99 = await agent.get("/api/transactions?page=99");
    assert.equal(p99.status, 200);
    assert.equal(p99.body.transactions.length, 0);

    // Literal special character search in notes + SQL-injection-like input
    const searchRes = await agent.get("/api/transactions?search=" + encodeURIComponent("_note%"));
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.transactions.length, 1);
    assert.equal(searchRes.body.transactions[0].title, "Expense #5");

    const sqliRes = await agent.get("/api/transactions?search=" + encodeURIComponent("' OR 1=1 --"));
    assert.equal(sqliRes.status, 200);
    assert.equal(sqliRes.body.transactions.length, 0);

    // Combined filter (expense + Food + UPI)
    const comboRes = await agent.get("/api/transactions?type=expense&category=Food&paymentMethod=UPI");
    assert.equal(comboRes.status, 200);
    assert.equal(comboRes.body.summary.transactionCount, 5);
    assert.equal(comboRes.body.summary.totalIncome, "0.00");
    assert.equal(comboRes.body.summary.totalExpenses, "30.00");

    // Sorting amount_desc
    const sortRes = await agent.get("/api/transactions?sort=amount_desc");
    assert.equal(sortRes.status, 200);
    assert.equal(sortRes.body.transactions[0].amount, "10.00");

    // Invalid query params rejected
    assert.equal((await agent.get("/api/transactions?page=0")).status, 400);
    assert.equal((await agent.get("/api/transactions?pageSize=50")).status, 400);
    assert.equal((await agent.get("/api/transactions?sort=hack")).status, 400);
    assert.equal((await agent.get("/api/transactions?from=2026-12-10&to=2026-12-01")).status, 400);
  });

  it("updates, permanently deletes, and enforces strict cross-account ownership isolation", async () => {
    const userA = await createVerifiedAgent("usera");
    const userB = await createVerifiedAgent("userb");

    const created = await userA.agent
      .post("/api/transactions")
      .set("X-CSRF-Token", userA.csrfToken)
      .send({
        type: "expense",
        title: "Dinner",
        amount: "500.00",
        category: "Food",
        date: "2026-12-01",
        paymentMethod: "Cash",
        notes: "Initial note"
      });
    assert.equal(created.status, 201);
    const txId = created.body.transaction.id;

    // Cross-account isolation: User B cannot view, update, delete, or list User A's transaction
    assert.equal((await userB.agent.get(`/api/transactions/${txId}`)).status, 404);
    assert.equal(
      (
        await userB.agent
          .patch(`/api/transactions/${txId}`)
          .set("X-CSRF-Token", userB.csrfToken)
          .send({ title: "Stolen" })
      ).status,
      404
    );
    assert.equal(
      (
        await userB.agent
          .delete(`/api/transactions/${txId}`)
          .set("X-CSRF-Token", userB.csrfToken)
      ).status,
      404
    );
    const listB = await userB.agent.get("/api/transactions");
    assert.equal(listB.body.summary.transactionCount, 0);

    // Owner partial update + explicit null clearing + type conversion validation
    const badConvert = await userA.agent
      .patch(`/api/transactions/${txId}`)
      .set("X-CSRF-Token", userA.csrfToken)
      .send({ type: "income" }); // Food is invalid for income
    assert.equal(badConvert.status, 400);

    const updated = await userA.agent
      .patch(`/api/transactions/${txId}`)
      .set("X-CSRF-Token", userA.csrfToken)
      .send({
        type: "income",
        category: "Gift",
        amount: "750.25",
        notes: null,
        paymentMethod: null
      });
    assert.equal(updated.status, 200);
    assert.equal(updated.body.transaction.type, "income");
    assert.equal(updated.body.transaction.category, "Gift");
    assert.equal(updated.body.transaction.amount, "750.25");
    assert.equal(updated.body.transaction.notes, null);
    assert.equal(updated.body.transaction.paymentMethod, null);
    assert.equal(updated.body.transaction.createdAt, created.body.transaction.createdAt);

    // Permanent deletion
    const delRes = await userA.agent
      .delete(`/api/transactions/${txId}`)
      .set("X-CSRF-Token", userA.csrfToken);
    assert.equal(delRes.status, 204);
    assert.equal(delRes.text, "");

    // Repeated delete & get return 404
    assert.equal((await userA.agent.get(`/api/transactions/${txId}`)).status, 404);
    assert.equal(
      (
        await userA.agent
          .delete(`/api/transactions/${txId}`)
          .set("X-CSRF-Token", userA.csrfToken)
      ).status,
      404
    );
  });

  it("handles concurrent updates to the same transaction safely without lost updates or invalid merged state", async () => {
    const { agent, csrfToken } = await createVerifiedAgent("concurrent");

    const created = await agent
      .post("/api/transactions")
      .set("X-CSRF-Token", csrfToken)
      .send({
        type: "expense",
        title: "Original Title",
        amount: "100.00",
        category: "Food",
        date: "2026-12-01"
      });
    assert.equal(created.status, 201);
    const txId = created.body.transaction.id;

    // 1. Compatible concurrent PATCHes to the same row
    const [p1, p2] = await Promise.all([
      agent
        .patch(`/api/transactions/${txId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ title: "Concurrent Title" }),
      agent
        .patch(`/api/transactions/${txId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ amount: "450.25" })
    ]);

    assert.ok([200, 409].includes(p1.status), `Unexpected status ${p1.status}`);
    assert.ok([200, 409].includes(p2.status), `Unexpected status ${p2.status}`);

    const afterCompatible = await agent.get(`/api/transactions/${txId}`);
    assert.equal(afterCompatible.status, 200);
    if (p1.status === 200 && p2.status === 200) {
      assert.equal(afterCompatible.body.transaction.title, "Concurrent Title");
      assert.equal(afterCompatible.body.transaction.amount, "450.25");
    }

    // 2. Concurrent type/category transition must never leave invalid (income, Travel) state
    const [incPatch, catPatch] = await Promise.all([
      agent
        .patch(`/api/transactions/${txId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ type: "income", category: "Gift" }),
      agent
        .patch(`/api/transactions/${txId}`)
        .set("X-CSRF-Token", csrfToken)
        .send({ category: "Travel" })
    ]);

    assert.ok([200, 400, 409].includes(incPatch.status), `Unexpected status ${incPatch.status}`);
    assert.ok([200, 400, 409].includes(catPatch.status), `Unexpected status ${catPatch.status}`);

    const finalTx = (await agent.get(`/api/transactions/${txId}`)).body.transaction;
    if (finalTx.type === "income") {
      assert.equal(finalTx.category, "Gift");
    } else {
      assert.equal(finalTx.type, "expense");
      assert.equal(finalTx.category, "Travel");
    }
  });
});
