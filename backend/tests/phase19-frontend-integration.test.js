import { describe, it } from "node:test";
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

const auth = require("../../frontend/js/auth.js");

describe("Phase 19 Frontend Verification & Recovery Modules", () => {
  it("validates email-only and reset-password inputs without leaking confirmNewPassword", () => {
    const emailOk = auth.validateEmailOnlyInput({ email: "  User@Example.COM " });
    assert.equal(emailOk.ok, true);
    assert.equal(emailOk.value.email, "user@example.com");
    assert.equal(auth.validateEmailOnlyInput({ email: "invalid" }).ok, false);

    const resetMismatch = auth.validateResetPasswordInput({
      newPassword: "StrongPassword@123",
      confirmNewPassword: "DifferentPassword@123"
    });
    assert.equal(resetMismatch.ok, false);
    assert.ok(resetMismatch.errors.confirmNewPassword);

    const resetOk = auth.validateResetPasswordInput({
      newPassword: "StrongPassword@123",
      confirmNewPassword: "StrongPassword@123"
    });
    assert.equal(resetOk.ok, true);
    assert.deepEqual(Object.keys(resetOk.value), ["newPassword"]);
    assert.equal("confirmNewPassword" in resetOk.value, false);
  });

  it("extracts fragment tokens safely into memory and strips them via history.replaceState", () => {
    let replacedUrl = null;
    const fakeHistory = {
      replaceState(_state, _title, url) {
        replacedUrl = url;
      }
    };
    const validToken = "AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-";
    const ok = auth.extractAndStripFragmentToken(
      { pathname: "/reset-password", search: "", hash: `#token=${validToken}` },
      fakeHistory
    );
    assert.equal(ok.status, "present");
    assert.equal(ok.token, validToken);
    assert.equal(replacedUrl, "/reset-password");

    const missing = auth.extractAndStripFragmentToken(
      { pathname: "/verify-email", search: "", hash: "" },
      fakeHistory
    );
    assert.equal(missing.status, "missing");
    assert.equal(missing.token, null);

    const malformed = auth.extractAndStripFragmentToken(
      { pathname: "/verify-email", search: "", hash: "#token=bad!" },
      fakeHistory
    );
    assert.equal(malformed.status, "malformed");
    assert.equal(malformed.token, null);
  });

  it("serves Phase 19 HTML pages with strict CSP, Referrer-Policy, unique IDs, and zero token storage", async () => {
    const app = createApp();

    for (const route of ["/verify-email", "/reset-password"]) {
      const res = await request(app).get(route);
      assert.equal(res.status, 200);
      assert.equal(res.headers["referrer-policy"], "no-referrer");
      assert.ok(res.headers["content-security-policy"].includes("script-src 'self'"));
    }

    for (const route of ["/resend-verification", "/forgot-password"]) {
      const res = await request(app).get(route);
      assert.equal(res.status, 200);
      assert.ok(res.headers["content-security-policy"].includes("script-src 'self'"));
    }

    for (const file of [
      "verify-email.html",
      "resend-verification.html",
      "forgot-password.html",
      "reset-password.html"
    ]) {
      const html = fs.readFileSync(path.join(FRONTEND_DIR, file), "utf8");
      const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]);
      assert.equal(ids.length, new Set(ids).size, `Duplicate IDs found in ${file}`);
      assert.ok(html.includes('id="theme-toggle"'), `Missing theme-toggle in ${file}`);
    }

    for (const script of [
      "js/verify-email.js",
      "js/resend-verification.js",
      "js/forgot-password.js",
      "js/reset-password.js"
    ]) {
      const content = fs.readFileSync(path.join(FRONTEND_DIR, script), "utf8");
      assert.equal(content.includes("localStorage"), false, `${script} must not touch localStorage`);
      assert.equal(content.includes("sessionStorage"), false, `${script} must not touch sessionStorage`);
    }

    const loginHtml = fs.readFileSync(path.join(FRONTEND_DIR, "login.html"), "utf8");
    assert.ok(loginHtml.includes('href="/forgot-password"'));
    assert.ok(loginHtml.includes('href="/resend-verification"'));
    assert.ok(loginHtml.includes('id="auth-unavailable-screen"'));
    assert.ok(loginHtml.includes('id="auth-retry-btn"'));

    const registerHtml = fs.readFileSync(path.join(FRONTEND_DIR, "register.html"), "utf8");
    assert.ok(registerHtml.includes('href="/resend-verification"'));
    assert.ok(registerHtml.includes('id="auth-unavailable-screen"'));
    assert.ok(registerHtml.includes('id="auth-retry-btn"'));

    for (const route of ["/login", "/register"]) {
      const res = await request(app).get(route);
      assert.equal(res.status, 200);
      assert.equal(res.headers["cache-control"], "no-store");
    }
  });

  it("enforces guest-only redirects, bfcache pageshow revalidation, network error retry, and stale-response protection", async () => {
    function createFakeDomAndWindow() {
      const elements = {
        "auth-loading-screen": { hidden: false },
        "auth-page-shell": { hidden: true },
        "auth-unavailable-screen": { hidden: true },
        "auth-unavailable-message": { textContent: "" },
        "auth-retry-btn": {
          listeners: {},
          addEventListener(type, fn) {
            this.listeners[type] = fn;
          }
        }
      };
      const docListeners = {};
      const winListeners = {};
      const docObj = {
        visibilityState: "visible",
        getElementById(id) {
          return elements[id] || null;
        },
        addEventListener(type, fn) {
          docListeners[type] = fn;
        }
      };
      const winObj = {
        addEventListener(type, fn) {
          winListeners[type] = fn;
        }
      };
      return { elements, docListeners, winListeners, docObj, winObj };
    }

    // 1. Authenticated user on initial load -> redirects with replace("/"), never shows form
    const authCtx = createFakeDomAndWindow();
    let redirected = null;
    let formInitialized = 0;
    const guardAuth = auth.createGuestPageGuard({
      docObj: authCtx.docObj,
      winObj: authCtx.winObj,
      fetchUserFn: async () => ({ id: "user-1", email: "a@test.local" }),
      redirectFn: (url) => {
        redirected = url;
      },
      onUnauthenticated: () => {
        formInitialized += 1;
      }
    });
    const res1 = await guardAuth.start();
    assert.equal(res1.status, "authenticated");
    assert.equal(redirected, "/");
    assert.equal(formInitialized, 0);
    assert.equal(authCtx.elements["auth-page-shell"].hidden, true);

    // 2. Unauthenticated user -> shows form, then bfcache pageshow with active session -> hides form & redirects
    const bfCtx = createFakeDomAndWindow();
    let currentUserState = null;
    let bfRedirect = null;
    let bfFormInitCount = 0;
    const bfGuard = auth.createGuestPageGuard({
      docObj: bfCtx.docObj,
      winObj: bfCtx.winObj,
      fetchUserFn: async () => currentUserState,
      redirectFn: (url) => {
        bfRedirect = url;
      },
      onUnauthenticated: () => {
        bfFormInitCount += 1;
      }
    });

    const unauthRes = await bfGuard.start();
    assert.equal(unauthRes.status, "unauthenticated");
    assert.equal(bfCtx.elements["auth-page-shell"].hidden, false);
    assert.equal(bfFormInitCount, 1);

    // Simulate user signing in elsewhere, then pressing Back (pageshow with persisted: true)
    currentUserState = { id: "user-2", email: "b@test.local" };
    const pageshowPromise = bfCtx.winListeners.pageshow({ persisted: true });
    // Immediately hides stale form before async check completes
    assert.equal(bfCtx.elements["auth-loading-screen"].hidden, false);
    assert.equal(bfCtx.elements["auth-page-shell"].hidden, true);
    const afterBack = await pageshowPromise;
    assert.equal(afterBack.status, "authenticated");
    assert.equal(bfRedirect, "/");

    // 3. Network error -> shows retryable error screen, no redirect loop, no stale form exposed
    const errCtx = createFakeDomAndWindow();
    let errRedirect = null;
    const errGuard = auth.createGuestPageGuard({
      docObj: errCtx.docObj,
      winObj: errCtx.winObj,
      fetchUserFn: async () => {
        const err = new Error("Network failure");
        err.isNetworkError = true;
        throw err;
      },
      redirectFn: (url) => {
        errRedirect = url;
      }
    });
    const errRes = await errGuard.start();
    assert.equal(errRes.status, "error");
    assert.equal(errRedirect, null);
    assert.equal(errCtx.elements["auth-page-shell"].hidden, true);
    assert.equal(errCtx.elements["auth-unavailable-screen"].hidden, false);

    // 4. Stale earlier response cannot overwrite newer authentication state
    const staleCtx = createFakeDomAndWindow();
    let resolveSlow;
    let callNum = 0;
    let staleRedirect = null;
    const staleGuard = auth.createGuestPageGuard({
      docObj: staleCtx.docObj,
      winObj: staleCtx.winObj,
      fetchUserFn: () => {
        callNum += 1;
        if (callNum === 1) {
          return new Promise((r) => {
            resolveSlow = r;
          });
        }
        return Promise.resolve({ id: "user-3" });
      },
      redirectFn: (url) => {
        staleRedirect = url;
      }
    });
    const slowPromise = staleGuard.validateGuestSession({ forceRestart: true });
    const fastRes = await staleGuard.validateGuestSession({ forceRestart: true });
    assert.equal(fastRes.status, "authenticated");
    assert.equal(staleRedirect, "/");
    resolveSlow(null);
    const slowRes = await slowPromise;
    assert.equal(slowRes.status, "stale");
    assert.equal(staleCtx.elements["auth-page-shell"].hidden, true);

    // 5. Verify login.js & register.js wire createGuestPageGuard and replace("/") without touching token pages
    const loginJs = fs.readFileSync(path.join(FRONTEND_DIR, "js/login.js"), "utf8");
    const registerJs = fs.readFileSync(path.join(FRONTEND_DIR, "js/register.js"), "utf8");
    assert.ok(loginJs.includes("createGuestPageGuard"));
    assert.ok(loginJs.includes('window.location.replace("/")'));
    assert.ok(loginJs.includes("broadcastLogin"));
    assert.ok(registerJs.includes("createGuestPageGuard"));

    const verifyJs = fs.readFileSync(path.join(FRONTEND_DIR, "js/verify-email.js"), "utf8");
    const resetJs = fs.readFileSync(path.join(FRONTEND_DIR, "js/reset-password.js"), "utf8");
    assert.equal(verifyJs.includes("createGuestPageGuard"), false);
    assert.equal(resetJs.includes("createGuestPageGuard"), false);
  });
});
