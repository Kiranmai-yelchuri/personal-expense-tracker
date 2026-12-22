import { describe, it } from "node:test";
import assert from "node:assert/strict";
import request from "supertest";
import app, { createApp } from "../src/app.js";
import { validateEnv } from "../src/config/env.js";

describe("Backend App & Health API", () => {
  it("importing app.js does not start a listening server", () => {
    assert.equal(typeof app, "function");
    assert.equal(app.listening, undefined);
  });

  it("GET /api/health returns HTTP 200 with expected JSON", async () => {
    const res = await request(app).get("/api/health");
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"].includes("application/json"), true);
    assert.deepEqual(res.body, {
      status: "ok",
      service: "personal-expense-tracker",
      version: "1.0.0"
    });
  });

  it("unknown API routes return HTTP 404 JSON instead of HTML", async () => {
    const res = await request(app).get("/api/non-existent-endpoint");
    assert.equal(res.status, 404);
    assert.equal(res.headers["content-type"].includes("application/json"), true);
    assert.equal(res.body.error.code, "NOT_FOUND");
  });

  it("malformed JSON requests return HTTP 400 JSON without stack traces", async () => {
    const res = await request(app)
      .post("/api/health")
      .set("Content-Type", "application/json")
      .send("{bad json");
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "INVALID_JSON");
    assert.equal(res.body.stack, undefined);
  });

  it("GET / serves the existing frontend HTML with security headers", async () => {
    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.equal(res.headers["content-type"].includes("text/html"), true);
    assert.equal(res.text.includes("Personal Expense Tracker"), true);
    assert.ok(res.headers["content-security-policy"]);
    assert.equal(res.headers["x-content-type-options"], "nosniff");
  });

  it("serves frontend CSS, JS, and local Chart.js assets", async () => {
    const cssRes = await request(app).get("/css/style.css");
    assert.equal(cssRes.status, 200);
    assert.equal(cssRes.headers["content-type"].includes("text/css"), true);

    const jsRes = await request(app).get("/js/app.js");
    assert.equal(jsRes.status, 200);
    assert.equal(jsRes.headers["content-type"].includes("javascript"), true);

    const chartRes = await request(app).get("/js/vendor/chart.umd.min.js");
    assert.equal(chartRes.status, 200);
    assert.equal(chartRes.headers["content-type"].includes("javascript"), true);
  });

  it("GET /login and GET /register serve authentication pages with CSP headers", async () => {
    const loginRes = await request(app).get("/login");
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers["content-type"].includes("text/html"), true);
    assert.equal(loginRes.text.includes("Welcome back"), true);
    assert.ok(loginRes.headers["content-security-policy"]);

    const registerRes = await request(app).get("/register");
    assert.equal(registerRes.status, 200);
    assert.equal(registerRes.headers["content-type"].includes("text/html"), true);
    assert.equal(registerRes.text.includes("Create account"), true);
    assert.ok(registerRes.headers["content-security-policy"]);
  });
});

describe("Environment Validation", () => {
  it("accepts valid defaults and explicit values", () => {
    const defaults = validateEnv({});
    assert.equal(defaults.nodeEnv, "development");
    assert.equal(defaults.host, "127.0.0.1");
    assert.equal(defaults.port, 3000);
    assert.equal(defaults.hasDatabaseUrl, false);
    assert.equal(defaults.sessionTtlHours, 24);
    assert.equal(defaults.cookieSecure, false);

    const custom = validateEnv({
      NODE_ENV: "production",
      HOST: "0.0.0.0",
      PORT: "8080",
      APP_ORIGIN: "https://expense-tracker.onrender.com",
      DATABASE_URL: "postgresql://user:pass@ep-pooler.neon.tech/neondb?sslmode=require",
      COOKIE_SECURE: "true",
      CSRF_SECRET: "a".repeat(64),
      EMAIL_PROVIDER: "brevo",
      BREVO_API_KEY: "xkeysib-test-placeholder",
      BREVO_FROM_EMAIL: "no-reply@example.com"
    });
    assert.equal(custom.nodeEnv, "production");
    assert.equal(custom.host, "0.0.0.0");
    assert.equal(custom.port, 8080);
    assert.equal(custom.cookieSecure, true);
  });

  it("rejects invalid NODE_ENV, empty HOST, invalid PORT, and insecure production config", () => {
    assert.throws(() => validateEnv({ NODE_ENV: "staging" }), /Invalid NODE_ENV/);
    assert.throws(() => validateEnv({ HOST: "   " }), /Invalid HOST/);
    assert.throws(() => validateEnv({ PORT: "0" }), /Invalid PORT/);
    assert.throws(() => validateEnv({ PORT: "70000" }), /Invalid PORT/);
    assert.throws(() => validateEnv({ PORT: "abc" }), /Invalid PORT/);
    assert.throws(() => validateEnv({ DATABASE_URL: "mysql://localhost/db" }), /Invalid DATABASE_URL/);
    assert.throws(
      () => validateEnv({ NODE_ENV: "production", COOKIE_SECURE: "false", CSRF_SECRET: "a".repeat(32) }),
      /Invalid COOKIE_SECURE/
    );
    assert.throws(
      () => validateEnv({ NODE_ENV: "production", COOKIE_SECURE: "true", CSRF_SECRET: "short" }),
      /Invalid CSRF_SECRET/
    );
  });

  it("GET /api/ready returns 503 when readiness check fails", async () => {
    const downApp = createApp({ readinessChecker: async () => false });
    const res = await request(downApp).get("/api/ready");
    assert.equal(res.status, 503);
    assert.deepEqual(res.body, { status: "not_ready", database: "unavailable" });
  });
});
