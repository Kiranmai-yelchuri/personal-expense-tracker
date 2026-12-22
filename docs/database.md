# Database Documentation

The application uses **PostgreSQL 16** with **Prisma ORM (`6.19.3`)**. Schema source of truth lives in `backend/prisma/schema.prisma`.

## Entity Relationship Diagram

```mermaid
erDiagram
    User ||--o{ Transaction : "owns (CASCADE)"
    User ||--o{ Budget : "owns (CASCADE)"
    User ||--o{ Session : "holds (CASCADE)"
    User ||--o{ EmailVerificationToken : "has (CASCADE)"
    User ||--o{ PasswordResetToken : "has (CASCADE)"

    User {
        uuid id PK
        varchar full_name
        varchar email UK
        text password_hash
        timestamptz email_verified_at
        ThemePreference theme_preference
        timestamptz created_at
        timestamptz updated_at
    }

    Transaction {
        uuid id PK
        uuid user_id FK
        varchar type
        varchar title
        bigint amount_paise
        varchar category
        date date
        varchar payment_method
        text notes
        timestamptz created_at
        timestamptz updated_at
    }

    Budget {
        uuid id PK
        uuid user_id FK
        varchar category
        date month
        bigint amount_paise
        timestamptz created_at
        timestamptz updated_at
    }

    Session {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz revoked_at
    }

    EmailVerificationToken {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz used_at
    }

    PasswordResetToken {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz created_at
        timestamptz expires_at
        timestamptz used_at
    }
```

## Models & Constraints

### `User` (`users`)
- **Purpose:** Stores user accounts, Argon2id password hashes, email verification timestamps, and DB-backed appearance preference.
- **Primary Key:** `id` (`UUID`, default `uuid()`).
- **Important Fields:** `fullName` (`VarChar(120)`), `email` (`VarChar(255)`, unique, normalized lowercase), `passwordHash`, `emailVerifiedAt` (`Timestamptz(3)`, nullable), `themePreference` (`ThemePreference` enum: `light` | `dark`, default `light`).
- **Cascade Behavior:** Deleting a user cascades to `transactions`, `budgets`, `sessions`, `email_verification_tokens`, and `password_reset_tokens`.

### `Transaction` (`transactions`)
- **Purpose:** Stores user-owned income and expense entries.
- **Primary Key:** `id` (`UUID`).
- **Foreign Key:** `userId` -> `users.id` (`ON DELETE CASCADE`).
- **Important Fields:** `type` (`income` | `expense`), `title` (`VarChar(100)`), `amountPaise` (`BigInt`, positive integer paise), `category` (`VarChar(50)`), `date` (`Date`, calendar date without time), `paymentMethod` (`VarChar(32)`, nullable), `notes` (`Text`, nullable).
- **Indexes:** `[userId, date]`, `[userId, type, date]`, `[userId, category, date]`.
- **Business Rule:** Duplicate identical transactions are allowed (no uniqueness constraint on title/amount/date).

### `Budget` (`budgets`)
- **Purpose:** Stores category-based monthly spending limits.
- **Primary Key:** `id` (`UUID`).
- **Foreign Key:** `userId` -> `users.id` (`ON DELETE CASCADE`).
- **Important Fields:** `category` (`VarChar(50)`), `month` (`Date`, stored as the first day of the month `YYYY-MM-01`), `amountPaise` (`BigInt`).
- **Unique Constraint:** `@@unique([userId, category, month])` ensures at most one budget per user, category, and month while allowing different users to budget the same category and month independently.
- **Deletion Rule:** Deleting a budget does **not** delete transactions.

### `Session` (`sessions`)
- **Purpose:** Server-side cookie session store.
- **Primary Key:** `id` (`UUID`), **Foreign Key:** `userId` -> `users.id` (`ON DELETE CASCADE`).
- **Unique Constraint:** `tokenHash` (`VarChar(128)`, SHA-256 hash of opaque session token).
- **Indexes:** `[userId]`, `[expiresAt]`.

### `EmailVerificationToken` (`email_verification_tokens`) & `PasswordResetToken` (`password_reset_tokens`)
- **Purpose:** Independent, single-use token tables for 24-hour email verification and 30-minute password reset.
- **Primary Key:** `id` (`UUID`), **Foreign Key:** `userId` -> `users.id` (`ON DELETE CASCADE`).
- **Unique Constraint:** `tokenHash` (`VarChar(128)`, SHA-256 hash only; raw tokens are never stored).
- **Fields:** `createdAt`, `expiresAt` (DB check constraint enforces `expires_at > created_at`), `usedAt` (nullable).
- **Indexes:** `[userId]`, `[expiresAt]`.

## Key Storage & Migration Notes

- **Exact Monetary Storage:** All currency amounts are stored as **integer paise (`BigInt`)** (`1 INR = 100 paise`) to prevent IEEE-754 floating-point drift.
- **Applied Migrations (`backend/prisma/migrations/`):**
  1. `20261207164233_init` — Initial schema, tables, foreign keys, indexes, and SQL check constraints.
  2. `20261209185818_add_user_theme_preference` — Adds `ThemePreference` enum and `users.theme_preference`.
- **Connection URLs:** `schema.prisma` uses `url = env("DATABASE_URL")` (pooled runtime URL on Neon) and `directUrl = env("DIRECT_URL")` (direct connection for `prisma migrate deploy`).
