# Personal Expense Tracker

A full-stack personal finance management web application built with a same-origin Node.js/Express modular monolith, PostgreSQL with Prisma ORM, server-side cookie authentication, and a responsive Vanilla JavaScript frontend with Chart.js analytics.

The project demonstrates practical full-stack architecture, relational database modeling, exact integer-paise financial arithmetic, session/CSRF security, transactional email workflows, and cloud deployment preparation.

## Project Status

| Stage | Status |
|---|---|
| Application development (Auth, Transactions, Budgets, Dashboard, Analytics, Settings) | Completed |
| Local security audit & automated regression testing (`99/99` tests across `28` suites) | Completed |
| Production configuration & deployment preparation | Completed |
| Cloud deployment (Render Free + Neon Free) | Pending |
| Live Brevo HTTPS email delivery verification | Pending live deployment |

---

## Key Features

### Authentication & Account Management
- User registration with 24-hour email verification and resend verification support
- Secure sign-in with Argon2id password hashing and optional 24-hour Remember Me cookie persistence
- Server-side `HttpOnly` cookie sessions supporting multiple devices
- Forgot password and 30-minute single-use password reset flow
- Authenticated password change with current-password verification and automatic revocation of all sessions
- Current-session-only idempotent logout and profile full-name editing (email read-only)

### Dashboard
- Current-month (`Asia/Kolkata`) income, expenses, balance, and transaction count
- Current-month expense category breakdown doughnut chart
- Six-calendar-month income vs. expense bar chart
- Latest five transactions across all dates with automatic refresh after financial mutations

### Transaction Management
- Create, edit, and permanently delete income and expense transactions
- Case-insensitive search across titles and notes
- Filtering by type, category, payment method, and inclusive date range
- Sorting by date or amount (ascending/descending) with fixed 10-record server-side pagination
- Filtered financial summary totals calculated across all matching records

### Budget Management
- Category-based monthly budgets for expense categories (unique per user, category, and month)
- Real-time spending calculation from actual expense transactions
- Separate remaining and exceeded totals, usage percentage, capped progress bar, and threshold warnings
- Non-blocking overspending policy (transactions are never blocked by budget limits)

### Analytics
- Period filtering: `This Month`, `Last Month`, `Last 3 Months`, `Last 6 Months`, `This Year`, `All Time`, and `Custom` date range
- Summary metrics: total income, total expenses, net savings, savings rate, transaction count, and average expense
- Charts: category breakdown, monthly income vs. expense, daily/monthly spending trend, and payment method breakdown
- Financial insights: highest spending category, highest individual expense, total transactions, and average expense

### User Experience
- Responsive desktop and mobile layouts with accessible keyboard navigation and modal focus management
- Light and dark themes persisted in PostgreSQL and synchronized across devices/tabs

---

## Technology Stack

| Layer | Technology |
|---|---|
| Frontend | HTML5, CSS3, Vanilla JavaScript, Chart.js `4.4.7` (locally bundled) |
| Backend | Node.js `22.x` LTS, Express.js `5.3.0`, Zod `4.6.7`, Helmet `8.3.0`, Cookie-Parser `1.4.7` |
| Database & ORM | PostgreSQL `16`, Prisma ORM `6.19.3` |
| Security & Auth | Argon2id (`argon2` `0.45.2`), opaque SHA-256 hashed sessions, signed double-submit CSRF |
| Email Delivery | Nodemailer `10.6.6` + Mailpit (local); Brevo HTTPS Transactional Email API (production) |
| Testing & Tooling | Node.js built-in test runner (`node --test`), Supertest `7.3.2`, Docker, npm, Git |

### Approved Cloud Deployment Infrastructure (Pending Provisioning)
- **Hosting:** Render Free Web Service
- **Database:** Neon Free PostgreSQL
- **Production Email:** Brevo HTTPS API
- **Source Control:** Public GitHub repository

---

## Architecture Overview

```mermaid
flowchart LR
    Browser["Browser (HTML / CSS / Vanilla JS / Chart.js)"]
    Express["Express.js Server (backend/src/app.js)"]
    MW["Middleware (Helmet, Auth, Signed CSRF, Rate Limiters)"]
    Services["Controllers, Zod Validators & Domain Services"]
    Prisma["Prisma Client"]
    PG[("PostgreSQL 16")]
    Mailpit["Local SMTP / Mailpit"]
    Brevo["Brevo HTTPS API (Planned)"]

    Browser -->|"Same-Origin HTTP/HTTPS"| Express
    Express --> MW --> Services --> Prisma --> PG
    Services -->|"EMAIL_PROVIDER=smtp"| Mailpit
    Services -->|"EMAIL_PROVIDER=brevo"| Brevo
```

See [docs/architecture.md](docs/architecture.md) for the complete architecture and planned cloud deployment diagrams.

---

## Financial Business Rules

- **Currency & Precision:** All amounts are in **INR** and stored in PostgreSQL as **integer paise (`BigInt`)** (`1 INR = 100 paise`). API payloads format amounts as exact 2-decimal strings.
- **Timezone:** Date boundaries (`current_month`, `last_month`, future-date rejection) evaluate in `Asia/Kolkata` by default.
- **Dashboard vs. Transactions Summary:** The Dashboard summary always reflects the **current calendar month**, whereas the Transactions summary reflects **all records matching the active filters** (all-time when unfiltered).
- **Analytics Edge Cases:** `savingsRate = (income - expenses) / income * 100` (rounded to 1 decimal; `null` when income is `0`); `averageExpense = totalExpenses / expenseCount` (`null` when `expenseCount === 0`).
- **Budget Thresholds:** `within` (`< 80%`), `approaching` (`80%` to `< 100%`), `exhausted` (`100%`), and `over` (`> 100%`), computed authoritatively from exact paise. Deleting a transaction updates spending and restores budget remaining amounts without triggering overspending warnings.

---

## Project Structure

```text
Personal-Expense-Tracker/
├── backend/
│   ├── prisma/
│   │   ├── migrations/           # Versioned PostgreSQL migrations
│   │   └── schema.prisma         # User, Transaction, Budget, Session & Token models
│   ├── scripts/                  # Isolated manual test server & fixture scripts
│   ├── src/
│   │   ├── config/               # Env, auth, email provider, database & domain config
│   │   ├── controllers/          # HTTP request/response handlers
│   │   ├── middleware/           # Auth, CSRF, rate limiting, 404 & error handling
│   │   ├── routes/               # Express API routers
│   │   ├── services/             # Business logic & transactional persistence
│   │   ├── templates/            # Verification & password-reset email templates
│   │   ├── utils/                # Money, dates, aggregations, serializers, retry
│   │   ├── validators/           # Strict Zod input schemas
│   │   ├── app.js                # Express app configuration & static hosting
│   │   └── server.js             # HTTP listener & graceful shutdown
│   ├── tests/                    # Automated unit, API, DB & security test suites
│   ├── .env.example              # Sanitized development environment template
│   ├── .env.production.example   # Sanitized production environment template
│   ├── package.json
│   └── package-lock.json
├── docs/                         # Detailed technical documentation
├── frontend/                     # HTML pages, CSS themes, Vanilla JS & local Chart.js
├── docker-compose.mailpit.yml    # Local Mailpit email capture service
├── docker-compose.yml            # Local PostgreSQL 16 service
├── render.yaml                   # Render Free Web Service Blueprint
└── README.md
```

---

## Local Development Setup

### Prerequisites
- **Node.js:** `22.x` LTS (`>=22.0.0 <23.0.0`) and **npm** `>=10.0.0`
- **Docker Desktop** (or Docker Engine with Compose)
- **Git**

### 1. Start Local PostgreSQL and Mailpit
From the repository root:
```bash
docker compose up -d
docker compose -f docker-compose.mailpit.yml up -d
```

### 2. Configure Backend Environment
```bash
cd backend
cp .env.example .env
```
*(In Windows PowerShell: `Copy-Item .env.example .env`)*

Update `backend/.env` with your local PostgreSQL credentials and generate a `CSRF_SECRET`:
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

### 3. Install Dependencies, Generate Prisma Client & Run Migrations
```bash
npm ci
npx prisma generate
npx prisma migrate deploy
```

### 4. Start the Application
```bash
npm start
```
- **Application URL:** `http://127.0.0.1:3000`
- **Health Check:** `http://127.0.0.1:3000/api/health`
- **Database Readiness:** `http://127.0.0.1:3000/api/ready`
- **Mailpit Web Inbox:** `http://127.0.0.1:8025`

---

## Environment Variables

| Variable | Purpose | Required In | Example / Placeholder | Sensitive |
|---|---|---|---|---|
| `NODE_ENV` | Runtime mode (`development`, `test`, `production`) | All | `development` | No |
| `HOST` | Bind address (`127.0.0.1` local, `0.0.0.0` Render) | All | `127.0.0.1` | No |
| `PORT` | HTTP listening port | All | `3000` (`10000` on Render) | No |
| `APP_ORIGIN` | Trusted bare origin for links & CSRF Origin check | Production (HTTPS) | `http://127.0.0.1:3000` | No |
| `DATABASE_URL` | PostgreSQL runtime connection (Neon `-pooler` in prod) | All | `postgresql://user:pass@host:5432/db` | Yes |
| `DIRECT_URL` | Direct PostgreSQL URL for Prisma migrations | Production / CLI | `postgresql://user:pass@host:5432/db` | Yes |
| `CSRF_SECRET` | HMAC secret (`>=32` chars) for signed CSRF tokens | Production (`>=32`) | `<64-hex-chars>` | Yes |
| `COOKIE_SECURE` | Enforces `Secure` + `__Host-` cookie prefixes | Production (`true`) | `false` (local) / `true` (prod) | No |
| `TRUST_PROXY` | Express proxy hop count (`false` or `1`–`5`) | Production (`1`) | `false` (local) / `1` (Render) | No |
| `BUSINESS_TIMEZONE` | IANA timezone for date boundaries | All | `Asia/Kolkata` | No |
| `EMAIL_PROVIDER` | Email transport (`smtp` local, `brevo` prod) | All | `smtp` (local) / `brevo` (prod) | No |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_SECURE` | Nodemailer SMTP settings | When `smtp` | `127.0.0.1` / `1025` / `false` | No |
| `SMTP_FROM_NAME` / `SMTP_FROM_EMAIL` | Local SMTP sender identity | When `smtp` | `no-reply@expense-tracker.local` | No |
| `BREVO_API_KEY` | Brevo Transactional Email API key | When `brevo` | `<brevo-api-key>` | Yes |
| `BREVO_FROM_NAME` / `BREVO_FROM_EMAIL` | Verified Brevo sender identity | When `brevo` | `no-reply@example.com` | No |

> **Neon Connection Note:** Neon Free uses PgBouncer on `-pooler` endpoints for runtime queries (`DATABASE_URL`), while Prisma schema migrations (`prisma migrate deploy`) require the direct non-pooler endpoint (`DIRECT_URL`).

---

## Testing

Run the full automated suite from `backend/` against the isolated `expense_tracker_test` database:
```bash
npm run test:all
```
Latest verified baseline: **99 passing tests across 28 suites** (`0` failures, `0` skipped). See [docs/testing.md](docs/testing.md) for individual test scripts and coverage details.

---

## Documentation Index

- [Architecture Overview](docs/architecture.md)
- [Database Schema & Migrations](docs/database.md)
- [REST API Reference](docs/api.md)
- [Authentication & Security](docs/security.md)
- [Testing Guide](docs/testing.md)
- [Deployment Guide (Render + Neon + Brevo)](docs/deployment.md)
- [Screenshots Guide](docs/screenshots/README.md)
