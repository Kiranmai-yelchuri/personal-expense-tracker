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

const auth = require("../../frontend/js/auth.js");
const apiClient = require("../../frontend/js/api.js");
const usersApi = require("../../frontend/js/users-api.js");

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  apiClient.clearCsrfToken();
});

describe("Phase 18 Frontend Profile, Theme & Password Modules", () => {
  it("validates full names and generates safe Unicode initials", () => {
    assert.equal(auth.validateFullName("  Priya Sharma  ").value, "Priya Sharma");
    assert.equal(auth.validateFullName("   ").ok, false);
    assert.equal(auth.validateFullName("A".repeat(101)).ok, false);

    assert.equal(auth.getUserInitials("Manual Verified Tester"), "MT");
    assert.equal(auth.getUserInitials("Ravi Kumar"), "RK");
    assert.equal(auth.getUserInitials("Kiran"), "K");
    assert.equal(auth.getUserInitials("Priya Sharma"), "PS");
    assert.equal(auth.getUserInitials("   "), "?");
    assert.equal(auth.getUserInitials("José   Álvarez"), "JÁ");
  });

  it("validates change-password inputs and excludes confirmNewPassword from API payload", async () => {
    const mismatch = auth.validateChangePasswordInput({
      currentPassword: "OldPassword@123",
      newPassword: "NewPassword@456",
      confirmNewPassword: "DifferentPassword@456"
    });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.errors.confirmNewPassword, "Passwords do not match.");

    const same = auth.validateChangePasswordInput({
      currentPassword: "OldPassword@123",
      newPassword: "OldPassword@123",
      confirmNewPassword: "OldPassword@123"
    });
    assert.equal(same.ok, false);
    assert.ok(same.errors.newPassword);

    let sentBody = null;
    globalThis.fetch = async (url, init) => {
      if (url === "/api/auth/csrf") {
        return new Response(JSON.stringify({ csrfToken: "tok" }), {
          status: 200,
          headers: { "content-type": "application/json" }
        });
      }
      sentBody = JSON.parse(init.body);
      return new Response(
        JSON.stringify({ message: "Password changed", requiresLogin: true }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    };

    await usersApi.changePassword({
      currentPassword: "OldPassword@123",
      newPassword: "NewPassword@456"
    });
    assert.deepEqual(sentBody, {
      currentPassword: "OldPassword@123",
      newPassword: "NewPassword@456"
    });
    assert.equal("confirmNewPassword" in sentBody, false);
  });

  it("serves Phase 18 scripts under strict CSP, unique IDs, and zero legacy LocalStorage access", async () => {
    const app = createApp();
    const res = await request(app).get("/");
    assert.equal(res.status, 200);
    assert.ok(res.headers["content-security-policy"].includes("script-src 'self'"));
    assert.ok(res.text.includes("js/users-api.js"));

    const html = fs.readFileSync(path.join(FRONTEND_DIR, "index.html"), "utf8");
    for (const id of [
      "settings-profile-avatar",
      "settings-profile-name",
      "settings-profile-email",
      "edit-profile-modal",
      "change-password-modal",
      "cp-current-password",
      "cp-new-password",
      "cp-confirm-password"
    ]) {
      assert.ok(html.includes(`id="${id}"`), `Missing id="${id}"`);
    }

    const usersApiContent = fs.readFileSync(path.join(FRONTEND_DIR, "js/users-api.js"), "utf8");
    assert.equal(usersApiContent.includes("localStorage"), false);
    assert.equal(usersApiContent.includes("expense-tracker-transactions"), false);
    assert.equal(usersApiContent.includes("expense-tracker-budgets"), false);

    // Cross-tab theme broadcast is scoped by userId and guarded against stale profile responses
    const appSource = fs.readFileSync(path.join(FRONTEND_DIR, "js/app.js"), "utf8");
    assert.match(appSource, /themeMutationGen/);
    assert.match(appSource, /eventUserId && currentUser\.id === eventUserId/);
  });

  it("scopes cross-tab THEME_CHANGED broadcasts by userId", () => {
    const posted = [];
    const fakeChannel = {
      postMessage(msg) {
        posted.push(msg);
      }
    };
    auth.broadcastThemeChange(fakeChannel, "dark", "user-123");
    assert.deepEqual(posted, [{ type: "THEME_CHANGED", themePreference: "dark", userId: "user-123" }]);
  });
});
