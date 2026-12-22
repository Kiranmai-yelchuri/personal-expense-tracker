# Testing Documentation

Automated tests use Node.js's built-in `node:test` runner and `supertest`. Integration suites execute against an isolated PostgreSQL database (`expense_tracker_test`) using role `expense_tracker_test_user` and verify both database name and role before writing any test fixtures.

## Test Isolation & Safety
- **Database Guard:** Every integration suite parses `TEST_DATABASE_URL` and asserts `database === "expense_tracker_test"` and `username === "expense_tracker_test_user"`.
- **Scoped Fixtures:** Suites generate unique run-scoped emails/UUIDs and delete only the user records they own in `after` / `afterEach` hooks.
- **No Real External Emails:** Email verification and password recovery tests inject deterministic in-memory transports (`createEmailService({ transport })`) or mocked `fetchFn` handlers.

## Available Test Scripts (from `backend/`)

| Command | Scope |
|---|---|
| `npm test` | Express app, static hosting, headers, and environment validation (`tests/app.test.js`) |
| `npm run test:db` | PostgreSQL schema constraints, cascades, and indexes (`tests/database.test.js`) |
| `npm run test:auth` | Registration, login, sessions, logout, CSRF, and rate limits (`tests/auth.test.js`) |
| `npm run test:transactions` | Transaction CRUD, pagination, filters, money/date math, concurrency (`tests/transactions.test.js`, `tests/transaction-utils.test.js`) |
| `npm run test:budgets` | Budget CRUD, thresholds, and summaries (`tests/budgets.test.js`, `tests/budget-utils.test.js`) |
| `npm run test:phase16` | Phase 16 frontend financial state, pagination, and warning unit/DOM tests |
| `npm run test:dashboard` | Dashboard API aggregation, timezone, and query validation (`tests/dashboard.test.js`) |
| `npm run test:analytics` | Analytics API periods, insights, and isolation (`tests/analytics.test.js`) |
| `npm run test:phase17` | Phase 17 frontend analytics transformers & chart color tests |
| `npm run test:deletion` | Phase 17 deterministic transaction deletion regression suite (`tests/phase17-deletion-regression.test.js`) |
| `npm run test:users` | Profile (`GET`/`PATCH /api/users/me`) and DB theme preference APIs (`tests/users.test.js`) |
| `npm run test:password` | Password change, all-session revocation, stale-login race, rollback, parallel rate limit (`tests/password-change.test.js`) |
| `npm run test:phase18` | Phase 18 frontend profile, initials, and cross-tab theme scoping tests |
| `npm run test:verify` | Email verification & resend flows (`tests/email-verification.test.js`) |
| `npm run test:recovery` | Forgot-password & reset-password flows (`tests/password-recovery.test.js`) |
| `npm run test:phase19` | Phase 19 guest-page guard (`pageshow` bfcache), fragment token extraction, CSP tests |
| `npm run test:audit` | Phase 21 deferred budget fault (`503`, `P2034`), injection, and Dashboard query tests |
| `npm run test:prod` | Phase 22.1 production env validation, mocked Brevo HTTPS API, and proxy trust tests |
| `npm run test:all` | Runs all suites (`99` passing tests across `28` suites, `0` failures, `0` skipped) |

## Verification Coverage Distinction
- **Automated Integration & Unit Tests:** All `99` tests run via `npm --prefix backend run test:all` using real PostgreSQL (`expense_tracker_test`), Express/Supertest, and mocked/in-memory email transports.
- **Manual Browser Verification:** Core flows (registration, Mailpit verification, login/logout, bfcache navigation, transactions, budgets, dashboard, analytics, settings, password reset) were manually verified locally on port `3001` by the project owner.
- **Pending Live Cloud Verification:** Live Render deployment, Neon pooled/direct connectivity, Linux `argon2` build, and real Brevo inbox delivery remain pending cloud provisioning.
