# Authentication and Security Architecture

## Implemented Security Controls

### Password & Credential Security
- **Argon2id Hashing:** Implemented in `backend/src/services/password.service.js` using `argon2id`. Plaintext passwords are never stored or logged.
- **Policy Enforcement:** `8`–`128` characters, requiring uppercase (`\p{Lu}`), lowercase (`\p{Ll}`), numeric (`\p{Nd}`), and special (`[^\p{L}\p{Nd}\s]`) Unicode characters. Oversized passwords are rejected before hashing.
- **Constant-Time Mitigation for Unknown Users:** `loginUser` executes `verifyWithDummyHash` when an email is not found.

### Sessions & Cookies
- **Opaque Server-Side Sessions:** 32-byte cryptographically random tokens (`crypto.randomBytes`); only SHA-256 hashes are stored in `sessions`.
- **Absolute 24-Hour Expiration:** Sessions expire strictly 24 hours after creation (no sliding extension).
- **Cookie Flags:** `HttpOnly`, `SameSite=Lax`, `Path=/`, `Secure` in production (`COOKIE_SECURE=true`), and `__Host-` prefixes (`__Host-expense_tracker_session`, `__Host-expense_tracker_csrf`) in production.
- **Remember Me:** Controls only whether the cookie persists across browser restarts (never exceeds the 24-hour backend session TTL).
- **Atomic Revocation & Concurrency:** `changePassword` and `resetPasswordWithToken` acquire `SELECT ... FOR UPDATE` row locks, update `passwordHash`, revoke all user sessions, and invalidate unused reset tokens in one transaction. `loginUser` revalidates `password_hash` under `FOR UPDATE` before creating a session.

### CSRF, Origin & HTTP Headers
- **Signed Double-Submit CSRF:** HMAC-SHA256 bound to `"anon"` or `"session:<tokenHash>"`, compared with `crypto.timingSafeEqual`. Tokens rotate after login/logout.
- **Origin/Referer Validation:** State-changing requests (`POST`, `PATCH`, `DELETE`) verify `Origin` (or `Referer` fallback) against `APP_ORIGIN`.
- **Helmet & CSP:** Strict `default-src 'self'`, `script-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`.
- **Token Privacy:** Verification and reset links place tokens in URL fragments (`#token=...`). `/verify-email` and `/reset-password` send `Referrer-Policy: no-referrer`, extract tokens into memory only, and strip fragments via `history.replaceState`. Auth/API responses send `Cache-Control: no-store`.

### Input Validation, XSS & Account Isolation
- **Strict Zod Schemas:** `.strict()` schemas reject unknown fields, prototype pollution keys, and client-supplied `userId`.
- **Parameterized Queries:** All Prisma queries and `$queryRaw` calls use parameter binding.
- **Safe DOM Rendering:** Frontend uses `textContent` and `document.createElement` (zero `innerHTML`/`eval` sinks).
- **Account Isolation:** Every transaction/budget query scopes by `req.auth.user.id`; cross-account ID lookups return non-disclosing `404`.

### Rate Limiting
- Bounded in-memory counters (`MAX_STORE_ENTRIES = 10000`) with `Retry-After` (`429 RATE_LIMITED`) and synchronous `reserve`/`release` on password-change and token-verification/reset endpoints to block parallel bypasses.
- Configured limits:
  - CSRF token fetch: `60`/min per IP
  - Registration: `5`/15 min per IP
  - Login: `10`/15 min per IP, `5`/15 min per account
  - Password change: `5`/15 min per user, `20`/15 min per IP (after CSRF + schema validation)
  - Resend verification & Forgot password: `60s` cooldown per email, `3`/hour per email, `10`/hour per IP
  - Verify & Reset token submission: `10`/15 min per IP

## Known Limitations
- **Single-Process In-Memory Rate Limiting:** Counters reside in process memory; they reset on process restarts/free-tier sleep and are not shared across multiple server instances.
- **Reverse Proxy Trust:** Production uses `app.set("trust proxy", 1)` (`TRUST_PROXY=1`); behavior behind Render's proxy requires live verification after deployment.
- **Live Brevo Delivery:** Production email delivery via Brevo has been verified with mocked HTTP tests only; real sender verification and inbox deliverability remain pending live deployment.
- **Dependency Audit Notes:** `npm audit` reports `0` runtime-code vulnerabilities in production `dependencies`, `4` high transitive advisories under `prisma` CLI (`devDependencies`, executed during build/migrations), and `2` moderate transitive advisories under `nodemon` (`devDependencies`).
- **Scope Note:** This application has undergone internal security review and automated regression testing; it has not undergone independent third-party penetration testing.
