# Application Architecture

Personal Expense Tracker is structured as a **same-origin modular monolith**. A single Node.js + Express.js server serves the static HTML/CSS/Vanilla JS frontend and exposes authenticated `/api/*` REST endpoints backed by PostgreSQL via Prisma ORM.

## System Architecture

```mermaid
flowchart LR
    Browser["Browser (HTML5 / CSS3 / Vanilla JS / Chart.js 4.4.7)"]
    Express["Express.js 5 Application (backend/src/app.js)"]
    Static["Static Assets & Clean Page Routes (/login, /register, /verify-email, /reset-password)"]
    MW["Middleware (Helmet CSP, Cookie Parser, Auth Session, Signed Double-Submit CSRF, Rate Limiters)"]
    Ctrl["Controllers & Zod Validators"]
    Svc["Domain Services (Auth, Users, Transactions, Budgets, Dashboard, Analytics, Email)"]
    Prisma["Prisma Client 6.19.3"]
    PG[("PostgreSQL 16")]
    Mailpit["Local SMTP / Mailpit (EMAIL_PROVIDER=smtp)"]
    Brevo["Brevo HTTPS API (EMAIL_PROVIDER=brevo)"]

    Browser -->|"Same-Origin HTTP/HTTPS"| Express
    Express --> Static
    Express --> MW --> Ctrl --> Svc
    Svc --> Prisma --> PG
    Svc -->|"Development / Test"| Mailpit
    Svc -->|"Production (Planned)"| Brevo
```

## Planned Cloud Deployment Architecture (Not Yet Deployed)

```mermaid
flowchart TB
    User["User Browser"]
    Render["Render Free Web Service (Node.js 22 LTS + Express.js, Managed HTTPS, trust proxy = 1)"]
    NeonPool[("Neon Free PostgreSQL (Pooled Runtime URL)")]
    NeonDirect[("Neon Free PostgreSQL (Direct Migration URL)")]
    BrevoAPI["Brevo HTTPS Transactional Email API"]

    User -->|"HTTPS + __Host- HttpOnly Cookies"| Render
    Render -->|"Prisma Client (sslmode=require)"| NeonPool
    Render -.->|"Explicit prisma migrate deploy"| NeonDirect
    Render -->|"POST /v3/smtp/email (HTTPS)"| BrevoAPI
```

## Backend Module Responsibilities

| Directory | Responsibility |
|---|---|
| `backend/src/config/` | Environment validation (`env.js`), auth config (`auth.js`), email provider validation (`email.js`), Prisma singleton (`database.js`), transaction & budget domain constants (`transactions.js`, `budgets.js`). |
| `backend/src/middleware/` | Session authentication (`auth.middleware.js`), signed double-submit CSRF & Origin check (`csrf.middleware.js`), bounded in-memory rate limiters (`rate-limit.middleware.js`), 404 & centralized error handling (`not-found.js`, `error-handler.js`). |
| `backend/src/routes/` | Express route definitions binding auth, CSRF, rate-limit, and controller handlers. |
| `backend/src/validators/` | Strict Zod request schemas (`.strict()` to reject unknown fields and mass-assignment payloads). |
| `backend/src/controllers/` | Request parsing, response status/headers (`Cache-Control: no-store`, `Location`), and sanitized error mapping. |
| `backend/src/services/` | Transactional business logic, `FOR UPDATE` / `RepeatableRead` concurrency control, Argon2id hashing, token lifecycle, and SMTP/Brevo email delivery. |
| `backend/src/utils/` | Exact `BigInt` paise money helpers (`money.js`), `Asia/Kolkata` date helpers (`dates.js`, `analytics-periods.js`), PostgreSQL-side aggregation helpers (`financial-aggregations.js`), budget math (`budget-calculations.js`), serialization, and `P2034` retry helper (`prisma-retry.js`). |
| `backend/src/templates/` | HTML-escaped email verification and password-reset templates (HTML + plain text). |

## Frontend Architecture

- **Pages:** `index.html` (authenticated app shell), `login.html`, `register.html`, `verify-email.html`, `resend-verification.html`, `forgot-password.html`, `reset-password.html`.
- **Shared Modules:** `api.js` (CSRF-aware `fetch` wrapper), `auth.js` (validation, guest-page `pageshow` bfcache guard, `BroadcastChannel` cross-tab sync, fragment token extraction), `theme.js` (non-sensitive device theme cache reconciled with DB preference after login), `money.js`, `pagination.js`, `financial-state.js`, `analytics-transformers.js`, `budget-warnings.js`.
- **Rendering & Security:** All dynamic text is rendered using `textContent` and `document.createElement` (no `innerHTML` sinks); Chart.js `4.4.7` is bundled locally under `frontend/js/vendor/`.
