import { describe, it, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import request from "supertest";
import { createApp } from "../src/app.js";

const require = createRequire(import.meta.url);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, "../../frontend");

const money = require("../../frontend/js/money.js");
const pagination = require("../../frontend/js/pagination.js");
const budgetWarnings = require("../../frontend/js/budget-warnings.js");
const financialState = require("../../frontend/js/financial-state.js");
const apiClient = require("../../frontend/js/api.js");
const transactionsApi = require("../../frontend/js/transactions-api.js");
const budgetsApi = require("../../frontend/js/budgets-api.js");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  apiClient.clearCsrfToken();
});

describe("Phase 16 Frontend Money & Pagination Modules", () => {
  it("parses exact decimal strings to BigInt paise and formats INR without floating-point loss", () => {
    assert.equal(money.parseRupeesToPaise("0.01").paise, 1n);
    assert.equal(money.parseRupeesToPaise("9999999999999.99").paise, 999999999999999n);
    assert.equal(money.parseRupeesToPaise("250.5").normalized, "250.50");

    for (const bad of ["0", "0.00", "-10.00", "10.123", "10000000000000.00", "abc"]) {
      assert.equal(money.parseRupeesToPaise(bad).ok, false);
    }

    assert.equal(money.formatRupeeStringINR("125000.50"), "₹1,25,000.50");
    assert.equal(money.formatRupeeStringINR("-54.70"), "-₹54.70");
    assert.equal(money.formatRupeeStringINR("9999999999999.99"), "₹99,99,99,99,99,999.99");

    assert.equal(money.clampVisualProgressPercent("120.00"), 100);
    assert.equal(money.clampVisualProgressPercent("84.50"), 84.5);
    assert.equal(money.clampVisualProgressPercent("0.00"), 0);
  });

  it("builds compact numbered pagination with ellipsis and corrects page after deleting last item", () => {
    const empty = pagination.buildPaginationModel({ page: 1, totalItems: 0, totalPages: 0 });
    assert.equal(empty.totalPages, 0);
    assert.deepEqual(empty.items, []);

    const mid = pagination.buildPaginationModel({ page: 5, totalItems: 200, totalPages: 20 });
    assert.equal(mid.startItem, 41);
    assert.equal(mid.endItem, 50);
    assert.equal(mid.hasPreviousPage, true);
    assert.equal(mid.hasNextPage, true);
    assert.deepEqual(
      mid.items.map((x) => (x.type === "ellipsis" ? "..." : x.page)),
      [1, "...", 4, 5, 6, "...", 20]
    );

    // Deleting the sole item on page 3 moves back to page 2
    assert.equal(
      pagination.resolvePageAfterDelete({
        currentPage: 3,
        itemsOnPageBeforeDelete: 1,
        totalItemsBeforeDelete: 21
      }),
      2
    );
    // Deleting one of multiple items on page 2 keeps page 2
    assert.equal(
      pagination.resolvePageAfterDelete({
        currentPage: 2,
        itemsOnPageBeforeDelete: 3,
        totalItemsBeforeDelete: 13
      }),
      2
    );
  });
});

describe("Phase 16 Shared API Client & Endpoint Modules", () => {
  it("handles JSON, HTTP 204, AbortController cancellation, and safe CSRF-only retry", async () => {
    let callCount = 0;
    globalThis.fetch = async (url, init) => {
      callCount += 1;
      if (url === "/api/auth/csrf") {
        return new Response(JSON.stringify({ csrfToken: `tok-${callCount}` }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      if (url === "/api/transactions/tx-1" && init.method === "DELETE") {
        return new Response(null, { status: 204 });
      }
      if (url === "/api/transactions" && init.method === "POST") {
        if (init.headers["X-CSRF-Token"] === "tok-1") {
          return new Response(
            JSON.stringify({ error: { code: "CSRF_INVALID", message: "Invalid CSRF" } }),
            { status: 403, headers: { "content-type": "application/json" } }
          );
        }
        return new Response(JSON.stringify({ transaction: { id: "tx-2" } }), {
          status: 201,
          headers: { "content-type": "application/json" }
        });
      }
      return new Response(
        JSON.stringify({ error: { code: "DATABASE_UNAVAILABLE", message: "DB down" } }),
        { status: 503, headers: { "content-type": "application/json" } }
      );
    };

    // CSRF retry succeeds once on 403 CSRF_INVALID
    const created = await transactionsApi.createTransaction({ title: "Test" });
    assert.equal(created.transaction.id, "tx-2");

    // HTTP 204 returns null cleanly
    const deleted = await transactionsApi.deleteTransaction("tx-1");
    assert.equal(deleted, null);

    // 503 must NOT automatically retry a mutation
    let post503Calls = 0;
    globalThis.fetch = async (url) => {
      if (url === "/api/auth/csrf") {
        return new Response(JSON.stringify({ csrfToken: "tok-ok" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      post503Calls += 1;
      return new Response(
        JSON.stringify({ error: { code: "DATABASE_UNAVAILABLE", message: "Unavailable" } }),
        { status: 503, headers: { "content-type": "application/json" } }
      );
    };

    await assert.rejects(
      () => transactionsApi.createTransaction({ title: "NoRetry" }),
      (err) => err.status === 503 && err.code === "DATABASE_UNAVAILABLE"
    );
    assert.equal(post503Calls, 1);

    // Aborted GET request sets isAborted=true and isNetworkError=false
    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
      () => transactionsApi.listTransactions({ page: 1 }, { signal: abortCtrl.signal }),
      (err) => err.isAborted === true && err.isNetworkError === false && err.code === "REQUEST_ABORTED"
    );
  });

  it("builds transaction queries, Asia/Kolkata month defaults, and amount-only budget PATCH", async () => {
    const query = transactionsApi.buildTransactionListQuery({
      page: 2,
      sort: "highest",
      search: "  lunch ",
      type: "expense",
      category: "Food",
      paymentMethod: "Cash",
      from: "2026-12-01",
      to: "2026-12-08"
    });

    assert.equal(query.get("page"), "2");
    assert.equal(query.get("sort"), "amount_desc");
    assert.equal(query.get("search"), "lunch");
    assert.equal(query.get("type"), "expense");
    assert.equal(query.get("category"), "Food");
    assert.equal(query.get("paymentMethod"), "Cash");
    assert.equal(query.get("from"), "2026-12-01");
    assert.equal(query.get("to"), "2026-12-08");

    assert.equal(
      budgetsApi.getCurrentMonthInBusinessTimezone(
        "Asia/Kolkata",
        new Date("2026-12-31T19:00:00.000Z")
      ),
      "2027-01"
    );

    let patchBody = null;
    globalThis.fetch = async (url, init) => {
      if (url === "/api/auth/csrf") {
        return new Response(JSON.stringify({ csrfToken: "tok" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      patchBody = JSON.parse(init.body);
      return new Response(JSON.stringify({ budget: { id: "b-1", amount: "6000.00" } }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    };

    await budgetsApi.updateBudget("b-1", "6000.00");
    assert.deepEqual(patchBody, { amount: "6000.00" });
  });
});

describe("Phase 16 Synchronization, Warnings & Isolation", () => {
  it("identifies deduplicated affected budget scopes and clears state on auth reset", () => {
    const scopesCreate = financialState.computeAffectedBudgetScopes(null, {
      type: "expense",
      category: "Food",
      date: "2026-12-05"
    });
    assert.deepEqual(scopesCreate, [{ category: "Food", month: "2026-12" }]);

    // Category + month change refreshes both old and new scopes
    const scopesEdit = financialState.computeAffectedBudgetScopes(
      { type: "expense", category: "Food", date: "2026-11-30" },
      { type: "expense", category: "Travel", date: "2026-12-01" }
    );
    assert.deepEqual(scopesEdit, [
      { category: "Food", month: "2026-11" },
      { category: "Travel", month: "2026-12" }
    ]);
    assert.deepEqual(financialState.getUniqueMonthsFromScopes(scopesEdit), ["2026-11", "2026-12"]);

    // Income-only produces zero affected budget scopes
    assert.deepEqual(
      financialState.computeAffectedBudgetScopes(
        { type: "income", category: "Salary", date: "2026-12-01" },
        { type: "income", category: "Freelance", date: "2026-12-02" }
      ),
      []
    );

    const store = financialState.createFinancialStore("2026-12");
    const abortCtrl = new AbortController();
    store.getTransactionsState().abortController = abortCtrl;
    store.getTransactionsState().items = [{ id: "tx-1" }];
    const genBefore = store.getAuthGeneration();

    store.clearAll("2026-12");
    assert.equal(abortCtrl.signal.aborted, true);
    assert.equal(store.getAuthGeneration(), genBefore + 1);
    assert.deepEqual(store.getTransactionsState().items, []);
  });

  it("evaluates all approved budget warning transitions accurately", () => {
    const mk = (spent, status, usagePercentage, exceeded = "0.00") => ({
      id: "b-1",
      category: "Food",
      month: "2026-12",
      amount: "5000.00",
      spent,
      remaining: "0.00",
      exceeded,
      usagePercentage,
      status
    });

    // 1. Crossing 80% -> approaching
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("3500.00", "within", "70.00"),
        afterBudget: mk("4000.00", "approaching", "80.00")
      }).level,
      "approaching"
    );

    // 2. Staying within approaching -> no repeated warning
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("4000.00", "approaching", "80.00"),
        afterBudget: mk("4500.00", "approaching", "90.00")
      }),
      null
    );

    // 3. Reaching 100% -> exhausted
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("4500.00", "approaching", "90.00"),
        afterBudget: mk("5000.00", "exhausted", "100.00")
      }).level,
      "exhausted"
    );

    // 4. Crossing 100% -> over
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("5000.00", "exhausted", "100.00"),
        afterBudget: mk("5500.00", "over", "110.00", "500.00")
      }).level,
      "over"
    );

    // 5. Increasing overspending -> increased_over
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("5500.00", "over", "110.00", "500.00"),
        afterBudget: mk("6000.00", "over", "120.00", "1000.00")
      }).level,
      "increased_over"
    );

    // 6. Decreasing spending -> no warning
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("6000.00", "over", "120.00", "1000.00"),
        afterBudget: mk("5500.00", "over", "110.00", "500.00")
      }),
      null
    );

    // 7. Jumping within -> over produces single over warning
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("3500.00", "within", "70.00"),
        afterBudget: mk("6000.00", "over", "120.00", "1000.00")
      }).level,
      "over"
    );

    // 8. Rounded "80.00" with backend status "within" must NOT trigger warning
    assert.equal(
      budgetWarnings.evaluateBudgetWarningTransition({
        beforeBudget: mk("3500.00", "within", "70.00"),
        afterBudget: mk("3999.99", "within", "80.00")
      }),
      null
    );
  });

  it("preserves CSP headers, serves Phase 16 scripts, and keeps legacy LocalStorage isolated", async () => {
    const app = createApp();
    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.ok(res.headers["content-security-policy"].includes("script-src 'self'"));

    for (const scriptName of [
      "js/money.js",
      "js/pagination.js",
      "js/budget-warnings.js",
      "js/transactions-api.js",
      "js/budgets-api.js",
      "js/financial-state.js"
    ]) {
      assert.ok(res.text.includes(scriptName), `Missing script tag ${scriptName}`);
    }

    // Verify Phase 16 modules never reference legacy localStorage keys
    for (const modFile of [
      "api.js",
      "money.js",
      "pagination.js",
      "budget-warnings.js",
      "transactions-api.js",
      "budgets-api.js",
      "financial-state.js"
    ]) {
      const content = fs.readFileSync(path.join(FRONTEND_DIR, "js", modFile), "utf8");
      assert.equal(content.includes("expense-tracker-transactions"), false);
      assert.equal(content.includes("expense-tracker-budgets"), false);
      assert.equal(content.includes("localStorage"), false);
    }
  });
});
