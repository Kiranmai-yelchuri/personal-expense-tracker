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

const apiClient = require("../../frontend/js/api.js");
const dashboardApi = require("../../frontend/js/dashboard-api.js");
const analyticsApi = require("../../frontend/js/analytics-api.js");
const transformers = require("../../frontend/js/analytics-transformers.js");
const financialState = require("../../frontend/js/financial-state.js");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  apiClient.clearCsrfToken();
});

describe("Phase 17 Frontend Dashboard & Analytics Modules", () => {
  it("builds analytics queries for all period options and supports AbortController cancellation", async () => {
    assert.equal(analyticsApi.buildAnalyticsQuery({ type: "this_month" }).toString(), "period=current_month");
    assert.equal(analyticsApi.buildAnalyticsQuery({ type: "last_month" }).toString(), "period=last_month");
    assert.equal(analyticsApi.buildAnalyticsQuery({ type: "this_year" }).toString(), "period=current_year");
    assert.equal(analyticsApi.buildAnalyticsQuery({ type: "all_time" }).toString(), "period=all_time");
    assert.equal(
      analyticsApi.buildAnalyticsQuery({ type: "custom_month", customMonth: "2024-02" }).toString(),
      "period=custom&from=2024-02-01&to=2024-02-29"
    );
    assert.equal(
      analyticsApi.buildAnalyticsQuery({ type: "custom_year", customYear: "2025" }).toString(),
      "period=custom&from=2025-01-01&to=2025-12-31"
    );
    assert.equal(
      analyticsApi
        .buildAnalyticsQuery({ type: "custom_range", dateFrom: "2026-10-01", dateTo: "2026-12-09" })
        .toString(),
      "period=custom&from=2026-10-01&to=2026-12-09"
    );

    const abortCtrl = new AbortController();
    abortCtrl.abort();
    await assert.rejects(
      () => dashboardApi.getDashboard({ signal: abortCtrl.signal }),
      (err) => err.isAborted === true && err.isNetworkError === false
    );
  });

  it("transforms Dashboard & Analytics API payloads into Chart.js datasets with exact INR labels", () => {
    const cat = transformers.transformCategoryBreakdown(
      [
        { category: "Bills", amount: "3000.00" },
        { category: "Food", amount: "1000.00" }
      ],
      "4000.00"
    );
    assert.equal(cat.totalExpensesFormatted, "₹4,000.00");
    assert.equal(cat.items[0].percentage, 75);
    assert.equal(cat.items[1].percentage, 25);

    // Category color mapping: valid hex colors assigned by category identity, not array position
    for (const item of cat.items) {
      assert.match(item.color, /^#[0-9a-f]{6}$/i);
    }
    assert.equal(cat.items[0].color, transformers.CATEGORY_COLORS.Bills);
    assert.equal(cat.items[1].color, transformers.CATEGORY_COLORS.Food);

    const reversedCat = transformers.transformCategoryBreakdown(
      [
        { category: "Food", amount: "3000.00" },
        { category: "Bills", amount: "1000.00" }
      ],
      "4000.00"
    );
    assert.equal(reversedCat.items[0].color, transformers.CATEGORY_COLORS.Food);
    assert.equal(reversedCat.items[1].color, transformers.CATEGORY_COLORS.Bills);
    assert.equal(transformers.getCategoryColor("Unknown"), transformers.CATEGORY_COLORS.Other);

    const monthly = transformers.transformMonthlyOverview([
      { month: "2026-07", income: "0.00", expenses: "0.00" },
      { month: "2026-12", income: "25000.00", expenses: "4149.75" }
    ]);
    assert.equal(monthly.hasAnyData, true);
    assert.deepEqual(monthly.incomeStrings, ["0.00", "25000.00"]);

    const trend = transformers.transformSpendingTrend({
      granularity: "day",
      points: [{ date: "2026-12-01", amount: "250.50" }]
    });
    assert.equal(trend.granularity, "Daily");
    assert.deepEqual(trend.expenseStrings, ["250.50"]);

    const payment = transformers.transformPaymentMethodBreakdown([
      { paymentMethod: "Not specified", amount: "500.00" }
    ]);
    assert.equal(payment.items[0].paymentMethod, "Not specified");
    assert.equal(payment.items[0].amount, 500);
  });

  it("invalidates aggregates while preserving applied Analytics period, and clears all state on logout", () => {
    const store = financialState.createFinancialStore("2026-12");
    const analyticsState = store.getAnalyticsState();
    analyticsState.appliedPeriod = {
      type: "custom_month",
      customMonth: "2026-11",
      customYear: "",
      dateFrom: "",
      dateTo: ""
    };
    store.getDashboardState().isStale = false;
    analyticsState.isStale = false;

    store.invalidateAggregates();
    assert.equal(store.getDashboardState().isStale, true);
    assert.equal(analyticsState.isStale, true);
    assert.equal(analyticsState.appliedPeriod.type, "custom_month");
    assert.equal(analyticsState.appliedPeriod.customMonth, "2026-11");

    const dashAbort = new AbortController();
    const analyticsAbort = new AbortController();
    store.getDashboardState().abortController = dashAbort;
    store.getAnalyticsState().abortController = analyticsAbort;

    const genBefore = store.getAuthGeneration();
    store.clearAll("2026-12");
    assert.equal(dashAbort.signal.aborted, true);
    assert.equal(analyticsAbort.signal.aborted, true);
    assert.equal(store.getAuthGeneration(), genBefore + 1);
    assert.equal(store.getAnalyticsState().appliedPeriod.type, "this_month");
  });

  it("serves Phase 17 scripts under strict CSP and keeps legacy LocalStorage untouched", async () => {
    const app = createApp();
    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.ok(res.headers["content-security-policy"].includes("script-src 'self'"));

    for (const scriptName of [
      "js/dashboard-api.js",
      "js/analytics-api.js",
      "js/analytics-transformers.js"
    ]) {
      assert.ok(res.text.includes(scriptName), `Missing script tag ${scriptName}`);
    }

    for (const modFile of [
      "dashboard-api.js",
      "analytics-api.js",
      "analytics-transformers.js"
    ]) {
      const content = fs.readFileSync(path.join(FRONTEND_DIR, "js", modFile), "utf8");
      assert.equal(content.includes("expense-tracker-transactions"), false);
      assert.equal(content.includes("expense-tracker-budgets"), false);
      assert.equal(content.includes("localStorage"), false);
    }

    // Verify balanced HTML tags so sections stay inside <main class="main-content">
    const html = fs.readFileSync(path.join(FRONTEND_DIR, "index.html"), "utf8");
    const stack = [];
    const voidTags = new Set(["meta", "link", "input", "br", "hr", "img", "polygon", "line", "rect", "circle", "path", "polyline"]);
    const re = /<\/?([a-zA-Z0-9-]+)(?:[^>]*)>/g;
    let m;
    while ((m = re.exec(html)) !== null) {
      const full = m[0];
      const tag = m[1].toLowerCase();
      if (tag === "!doctype" || full.startsWith("<!--") || voidTags.has(tag) || full.endsWith("/>")) continue;
      if (full.startsWith("</")) {
        const top = stack.pop();
        assert.equal(top?.tag, tag, `HTML tag mismatch: expected </${top?.tag}>, got </${tag}>`);
      } else {
        stack.push({ tag });
      }
    }
    assert.equal(stack.length, 0);
    assert.ok(html.includes('id="transactions-pagination"'));
  });
});
