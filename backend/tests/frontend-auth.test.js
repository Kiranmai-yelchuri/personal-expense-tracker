import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const auth = require("../../frontend/js/auth.js");

describe("Frontend Auth Validation & Helpers", () => {
  it("normalizes email and validates login inputs without complexity rules", () => {
    const ok = auth.validateLoginInput({
      email: "  User@Example.COM ",
      password: "simple"
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.value.email, "user@example.com");
    assert.equal(ok.value.password, "simple");

    const empty = auth.validateLoginInput({ email: "", password: "" });
    assert.equal(empty.ok, false);
    assert.ok(empty.errors.email);
    assert.ok(empty.errors.password);

    const invalidEmail = auth.validateLoginInput({ email: "not-an-email", password: "abc" });
    assert.equal(invalidEmail.ok, false);
    assert.ok(invalidEmail.errors.email);

    const oversizedPass = auth.validateLoginInput({ email: "a@b.com", password: "x".repeat(129) });
    assert.equal(oversizedPass.ok, false);
    assert.ok(oversizedPass.errors.password);
  });

  it("validates registration inputs including Unicode password complexity and confirmPassword", () => {
    const valid = auth.validateRegistrationInput({
      fullName: "  Jane Doe  ",
      email: "  Jane@Example.COM ",
      password: "ValidPassword@123",
      confirmPassword: "ValidPassword@123"
    });
    assert.equal(valid.ok, true);
    assert.equal(valid.value.fullName, "Jane Doe");
    assert.equal(valid.value.email, "jane@example.com");
    assert.equal(valid.value.confirmPassword, undefined);

    const mismatch = auth.validateRegistrationInput({
      fullName: "Jane",
      email: "jane@example.com",
      password: "ValidPassword@123",
      confirmPassword: "OtherPassword@123"
    });
    assert.equal(mismatch.ok, false);
    assert.equal(mismatch.errors.confirmPassword, "Passwords do not match.");

    const cases = [
      { password: "Ab1@", expected: /8 characters/ },
      { password: "lowercase1@", expected: /uppercase/ },
      { password: "UPPERCASE1@", expected: /lowercase/ },
      { password: "NoNumber@Pass", expected: /number/ },
      { password: "NoSpecial123", expected: /special character/ },
      { password: "Aa1@" + "x".repeat(125), expected: /128 characters/ }
    ];
    for (const c of cases) {
      const r = auth.validateRegistrationInput({
        fullName: "Jane",
        email: "jane@example.com",
        password: c.password,
        confirmPassword: c.password
      });
      assert.equal(r.ok, false);
      assert.match(r.errors.password, c.expected);
    }
  });

  it("maps API and network errors to safe user-friendly messages", () => {
    assert.match(auth.mapAuthErrorMessage({ isNetworkError: true }), /Unable to connect/);
    assert.equal(auth.mapAuthErrorMessage({ status: 401 }), "Invalid email or password.");
    assert.match(
      auth.mapAuthErrorMessage({ status: 403, code: "EMAIL_NOT_VERIFIED" }),
      /check your email or request a new verification link/
    );
    assert.match(
      auth.mapAuthErrorMessage({ status: 429, retryAfterSeconds: 30 }),
      /wait 30 seconds/
    );
    assert.match(auth.mapAuthErrorMessage({ status: 503 }), /temporarily unavailable/);
  });

  it("computes user initials safely", () => {
    assert.equal(auth.getUserInitials("Jane Doe"), "JD");
    assert.equal(auth.getUserInitials("Alice"), "A");
    assert.equal(auth.getUserInitials(""), "?");
  });
});
