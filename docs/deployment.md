# Deployment Guide (Planned Free Cloud Stack)

> **Status:** Production configuration is prepared locally, **not yet deployed**. Cloud resources will be provisioned in subsequent deployment phases.

## Approved Free-Tier Architecture (₹0/Month Target)
- **Source Hosting:** Public GitHub repository
- **Application Hosting:** Render Free Web Service (Node.js `22.x` LTS)
- **Database:** Neon Free PostgreSQL
- **Transactional Email:** Brevo HTTPS Transactional Email API (`EMAIL_PROVIDER=brevo`)

## 1. Neon PostgreSQL Setup
1. Create a Neon project (PostgreSQL 16).
2. Obtain **both** connection strings with `?sslmode=require`:
   - **Pooled URL** (`-pooler` hostname) -> set as `DATABASE_URL` for runtime Prisma queries.
   - **Direct URL** (no `-pooler`) -> set as `DIRECT_URL` for Prisma schema migrations.
3. Apply existing migrations from an authorized local machine before serving traffic:
   ```bash
   cd backend
   DATABASE_URL="<NEON_POOLED_URL>" DIRECT_URL="<NEON_DIRECT_URL>" npx prisma migrate deploy
   ```
   Never run `prisma migrate dev`, `prisma migrate reset`, or `prisma db push --force-reset` against production.

## 2. Brevo Setup & Free-Tier Considerations
1. Create a Brevo account and generate a v3 API key (`BREVO_API_KEY`).
2. Configure a verified sender (`BREVO_FROM_EMAIL`, `BREVO_FROM_NAME`).
3. **Important Limitation:** Free-tier personal webmail senders (such as `@gmail.com`) can fail DMARC/SPF alignment when sent via third-party relays, causing spam filtering or rejection by Gmail/Yahoo. If deploying without a custom domain, verify actual inbox deliverability during live testing.

## 3. Render Free Web Service Setup
The repository includes a root `render.yaml` Blueprint:
- **Repository Root:** Repo root (ensures both `frontend/` and `backend/` are deployed).
- **Runtime:** Node.js `>=22.0.0 <23.0.0` (configured in `backend/package.json` `engines`).
- **Build Command:** `npm --prefix backend ci --include=dev && npm --prefix backend exec -- prisma generate`
- **Start Command:** `npm --prefix backend start`
- **Health Check Path:** `/api/health` (independent of DB so Neon cold-start pauses do not trigger restart loops; `/api/ready` verifies DB connectivity).

### Required Production Environment Variables
Generate `CSRF_SECRET` locally without sharing it:
```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set in Render Dashboard (reference template in `backend/.env.production.example`):
- `NODE_ENV=production`
- `HOST=0.0.0.0`
- `APP_ORIGIN=https://<your-service>.onrender.com` (bare HTTPS origin, no trailing slash)
- `DATABASE_URL` (Neon pooled URL)
- `DIRECT_URL` (Neon direct URL)
- `CSRF_SECRET` (`>= 64` hex chars)
- `COOKIE_SECURE=true`
- `TRUST_PROXY=1`
- `BUSINESS_TIMEZONE=Asia/Kolkata`
- `EMAIL_PROVIDER=brevo`
- `BREVO_API_KEY`
- `BREVO_FROM_NAME=Personal Expense Tracker`
- `BREVO_FROM_EMAIL`

## 4. Operational Limitations & Rollback
- **Cold Starts:** Render Free sleeps after inactivity and Neon Free suspends compute after ~5 minutes of inactivity; initial requests after idle periods may experience cold-start latency or transient `503 DATABASE_UNAVAILABLE` responses.
- **In-Memory Rate Limiting:** Rate-limit counters reset on Render process sleep or restart and are not shared across multiple instances.
- **Rollback:** Revert to the previous Render deploy in the Render Dashboard; avoid backward/destructive database schema edits on live data.
