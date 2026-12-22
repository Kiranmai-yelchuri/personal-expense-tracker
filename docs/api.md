# REST API Reference

All API endpoints are served on the same origin under `/api/*`.

## Conventions

- **Authentication:** `HttpOnly` session cookie (`expense_tracker_session` in development, `__Host-expense_tracker_session` in production when `COOKIE_SECURE=true`).
- **CSRF Protection:** All `POST`, `PATCH`, and `DELETE` endpoints require `X-CSRF-Token` matching the signed `expense_tracker_csrf` (or `__Host-expense_tracker_csrf`) cookie and a matching same-origin `Origin`/`Referer` header. Fetch a token via `GET /api/auth/csrf` and refresh it after login/logout.
- **Monetary Values:** Request and response amounts use exact 2-decimal INR strings (e.g., `"1250.50"`).
- **Error Format:**
  ```json
  {
    "error": {
      "code": "VALIDATION_ERROR",
      "message": "Human-readable error description."
    }
  }
  ```

---

## Health & Readiness

### `GET /api/health`
- **Auth / CSRF:** None.
- **Response (`200`):** `{ "status": "ok", "service": "personal-expense-tracker", "version": "1.0.0" }`.

### `GET /api/ready`
- **Auth / CSRF:** None.
- **Response (`200` / `503`):** `{ "status": "ready", "database": "connected" }` or `{ "status": "not_ready", "database": "unavailable" }`.

---

## Authentication, Verification & Recovery

### `GET /api/auth/csrf`
- **Auth / CSRF:** Optional session; returns `Cache-Control: no-store`.
- **Response (`200`):** `{ "csrfToken": "<signed-token>" }`.

### `POST /api/auth/register`
- **Auth / CSRF:** Public; requires CSRF.
- **Body:** `{ "fullName": "Priya Sharma", "email": "priya@example.com", "password": "StrongPassword@123" }`.
- **Response (`202`):** `{ "message": "If your registration can be completed, please check your email for verification instructions." }` (enumeration-resistant; no session created).

### `POST /api/auth/resend-verification`
- **Auth / CSRF:** Public; requires CSRF.
- **Body:** `{ "email": "priya@example.com" }`.
- **Response (`202`):** `{ "message": "If the account exists and requires verification, verification instructions will be sent." }`.

### `POST /api/auth/verify-email`
- **Auth / CSRF:** Public; requires CSRF.
- **Body:** `{ "token": "<raw-verification-token>" }`.
- **Response (`200` / `400`):** `{ "message": "Email verified successfully. You can now sign in." }` or `400 INVALID_OR_EXPIRED_TOKEN`.

### `POST /api/auth/login`
- **Auth / CSRF:** Public; requires CSRF.
- **Body:** `{ "email": "priya@example.com", "password": "StrongPassword@123", "rememberMe": false }`.
- **Responses:** `200` `{ "user": { "id", "fullName", "email", "emailVerified", "themePreference" } }`, `401 INVALID_CREDENTIALS`, `403 EMAIL_NOT_VERIFIED`, `429 RATE_LIMITED`.

### `GET /api/auth/me`
- **Auth / CSRF:** Required; no CSRF.
- **Response (`200` / `401`):** `{ "user": { "id", "fullName", "email", "emailVerified", "themePreference" } }`.

### `POST /api/auth/logout`
- **Auth / CSRF:** Optional session; requires CSRF. Idempotent.
- **Response (`200`):** `{ "message": "Logged out successfully." }` (revokes current session only and clears cookies).

### `POST /api/auth/change-password`
- **Auth / CSRF:** Required; requires CSRF.
- **Body:** `{ "currentPassword": "...", "newPassword": "..." }`.
- **Responses:** `200` `{ "message": "Password changed successfully. Please sign in again.", "requiresLogin": true }` (revokes all sessions & unused reset tokens, clears cookies), `400 CURRENT_PASSWORD_INCORRECT`, `400 PASSWORD_UNCHANGED`, `409 PASSWORD_CHANGE_CONFLICT`, `429 RATE_LIMITED`.

### `POST /api/auth/forgot-password`
- **Auth / CSRF:** Public; requires CSRF.
- **Body:** `{ "email": "priya@example.com" }`.
- **Response (`202`):** `{ "message": "If an eligible account exists, password reset instructions will be sent to the registered email address." }`.

### `POST /api/auth/reset-password`
- **Auth / CSRF:** Public (clears cookies only if active browser session belongs to the reset user); requires CSRF.
- **Body:** `{ "token": "<raw-reset-token>", "newPassword": "..." }`.
- **Responses:** `200` `{ "message": "Password reset successfully. Please sign in with your new password.", "requiresLogin": true }`, `400 INVALID_OR_EXPIRED_TOKEN`, `400 PASSWORD_UNCHANGED`, `409 PASSWORD_RESET_CONFLICT`.

---

## User Profile & Preferences

### `GET /api/users/me`
- **Auth / CSRF:** Required; rejects query parameters (`400 VALIDATION_ERROR`).
- **Response (`200`):** `{ "user": { "id", "fullName", "email", "emailVerified", "emailVerifiedAt", "themePreference", "createdAt", "updatedAt" } }`.

### `PATCH /api/users/me`
- **Auth / CSRF:** Required; requires CSRF.
- **Body:** `{ "fullName": "Priya S." }` (`1`–`100` chars; email is read-only).
- **Response (`200`):** `{ "user": { ... } }`.

### `PATCH /api/users/me/preferences`
- **Auth / CSRF:** Required; requires CSRF.
- **Body:** `{ "themePreference": "dark" }` (`"light"` | `"dark"`).
- **Response (`200`):** `{ "preferences": { "themePreference": "dark" }, "user": { ... } }`.

---

## Transactions

All `/api/transactions` endpoints require authentication; mutations require CSRF. Cross-account access returns `404 TRANSACTION_NOT_FOUND`.

### `POST /api/transactions`
- **Body:**
  ```json
  {
    "type": "expense",
    "title": "Groceries",
    "amount": "1000.00",
    "category": "Food",
    "date": "2026-12-02",
    "paymentMethod": "Cash",
    "notes": "Weekly market"
  }
  ```
- **Categories:** Income (`Salary`, `Pocket Money`, `Freelance`, `Gift`, `Other`), Expense (`Food`, `Travel`, `Shopping`, `Education`, `Entertainment`, `Health`, `Bills`, `Other`).
- **Payment Methods:** `Cash`, `UPI`, `Debit Card`, `Credit Card`, `Bank Transfer`, `Other` (or `null`).
- **Response (`201`):** `{ "transaction": { ... } }`.

### `GET /api/transactions`
- **Query Params:** `page` (default `1`, fixed `10` items/page), `search` (max `100`), `type` (`all` | `income` | `expense`), `category`, `paymentMethod` (including `"Not specified"`), `from` (`YYYY-MM-DD`), `to` (`YYYY-MM-DD`), `sort` (`date_desc` | `date_asc` | `amount_desc` | `amount_asc`).
- **Response (`200`):** `{ "transactions": [...], "pagination": { "page", "pageSize": 10, "totalItems", "totalPages", "hasPreviousPage", "hasNextPage" }, "summary": { "totalIncome", "totalExpenses", "balance", "transactionCount" } }`.

### `GET /api/transactions/:id` | `PATCH /api/transactions/:id` | `DELETE /api/transactions/:id`
- `GET` -> `200 { "transaction": { ... } }` or `404`.
- `PATCH` -> partial update of `type`, `title`, `amount`, `category`, `date`, `paymentMethod`, `notes` -> `200 { "transaction": { ... } }`.
- `DELETE` -> permanent delete -> `204 No Content`.

---

## Budgets

All `/api/budgets` endpoints require authentication; mutations require CSRF. Only expense categories are permitted. Year range: `1970`–`2100`.

### `POST /api/budgets`
- **Body:** `{ "category": "Food", "month": "2026-12", "amount": "5000.00" }`.
- **Response (`201` / `409 BUDGET_ALREADY_EXISTS`):** `{ "budget": { "id", "category", "month", "amount", "spent", "remaining", "exceeded", "usagePercentage", "status", "createdAt", "updatedAt" } }`.

### `GET /api/budgets?month=YYYY-MM`
- **Response (`200`):**
  ```json
  {
    "month": "2026-12",
    "budgets": [...],
    "summary": {
      "totalBudget": "5000.00",
      "totalSpent": "1650.75",
      "totalRemaining": "3349.25",
      "totalExceeded": "0.00",
      "budgetCount": 1,
      "statusCounts": { "within": 1, "approaching": 0, "exhausted": 0, "over": 0 }
    }
  }
  ```

### `GET /api/budgets/:id` | `PATCH /api/budgets/:id` | `DELETE /api/budgets/:id`
- `PATCH` accepts `{ "amount": "6000.00" }` only (category and month are immutable).
- `DELETE` returns `204 No Content` without deleting transactions.

---

## Dashboard & Analytics

### `GET /api/dashboard`
- **Auth:** Required. Rejects unsupported query parameters (`400 VALIDATION_ERROR`).
- **Response (`200`):** `{ "currentMonth", "timezone", "summary": { "totalIncome", "totalExpenses", "balance", "transactionCount" }, "expenseByCategory": [...], "monthlyOverview": [6 months], "recentTransactions": [latest 5] }`.

### `GET /api/analytics?period=...`
- **Auth:** Required.
- **Periods:** `current_month` (default), `last_month`, `last_3_months`, `last_6_months`, `current_year`, `all_time`, `custom` (requires `from` & `to` `YYYY-MM-DD`).
- **Response (`200`):** `{ "period", "summary": { "totalIncome", "totalExpenses", "netSavings", "savingsRate", "transactionCount", "expenseCount" }, "expenseByCategory", "monthlyOverview", "spendingTrend": { "granularity": "day" | "month", "points": [...] }, "paymentMethodBreakdown", "insights": { "highestCategory", "highestExpense", "totalTransactionCount", "averageExpense" } }`.
