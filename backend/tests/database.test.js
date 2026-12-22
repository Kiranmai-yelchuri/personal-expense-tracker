import { describe, it, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "../src/config/env.js";
import { createApp } from "../src/app.js";
import { checkDatabaseReadiness } from "../src/config/database.js";

loadEnvFile();

const testDbUrl = process.env.TEST_DATABASE_URL;
assert.ok(testDbUrl, "TEST_DATABASE_URL must be configured in backend/.env");

const parsedUrl = new URL(testDbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
assert.equal(
  dbName,
  "expense_tracker_test",
  `Refusing to run database tests against "${dbName}". Must target "expense_tracker_test".`
);

const prisma = new PrismaClient({
  datasources: {
    db: { url: testDbUrl }
  }
});

const SUITE_RUN_ID = randomUUID().slice(0, 8);

function uniqueEmail(prefix) {
  return `${prefix}.${SUITE_RUN_ID}.${randomUUID().slice(0, 8)}@dbtest.local`;
}

describe("PostgreSQL & Prisma Database Integration Tests", () => {
  const ownedUserIds = [];

  async function createOwnedUser({ fullName, email, passwordHash = "synthetic-hash" }) {
    const user = await prisma.user.create({
      data: { fullName, email, passwordHash }
    });
    ownedUserIds.push(user.id);
    return user;
  }

  async function cleanupOwnedFixtures() {
    if (ownedUserIds.length === 0) {
      return;
    }
    const ids = [...ownedUserIds];
    ownedUserIds.length = 0;

    await prisma.passwordResetToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.emailVerificationToken.deleteMany({ where: { userId: { in: ids } } });
    await prisma.session.deleteMany({ where: { userId: { in: ids } } });
    await prisma.budget.deleteMany({ where: { userId: { in: ids } } });
    await prisma.transaction.deleteMany({ where: { userId: { in: ids } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  }

  before(async () => {
    await prisma.$connect();
  });

  afterEach(async () => {
    await cleanupOwnedFixtures();
  });

  after(async () => {
    await cleanupOwnedFixtures();
    await prisma.$disconnect();
  });

  it("connects to the isolated test database", async () => {
    const ok = await checkDatabaseReadiness(prisma);
    assert.equal(ok, true);
  });

  it("creates a user and rejects duplicate normalized email (case-insensitive)", async () => {
    const email = uniqueEmail("alice");
    const user = await createOwnedUser({
      fullName: "Test User",
      email,
      passwordHash: "synthetic-hash-placeholder"
    });
    assert.ok(user.id);

    const mixedCaseEmail = email.replace("alice", "Alice").replace("@dbtest.local", "@DBTEST.LOCAL");
    await assert.rejects(
      () =>
        createOwnedUser({
          fullName: "Duplicate Alice",
          email: mixedCaseEmail,
          passwordHash: "synthetic-hash-placeholder"
        }),
      (err) => err.code === "P2002"
    );
  });

  it("creates valid transactions with exact integer paise and rejects invalid FK/amounts", async () => {
    const user = await createOwnedUser({
      fullName: "Tx User",
      email: uniqueEmail("txuser")
    });

    const tx = await prisma.transaction.create({
      data: {
        userId: user.id,
        type: "expense",
        title: "Groceries",
        amountPaise: 125075n,
        category: "Food",
        date: new Date("2026-12-05T00:00:00.000Z"),
        paymentMethod: "UPI",
        notes: "Weekly produce"
      }
    });
    assert.equal(tx.amountPaise, 125075n);

    // Invalid foreign key
    await assert.rejects(
      () =>
        prisma.transaction.create({
          data: {
            userId: randomUUID(),
            type: "expense",
            title: "Orphan",
            amountPaise: 100n,
            category: "Food",
            date: new Date("2026-12-05T00:00:00.000Z")
          }
        }),
      (err) => err.code === "P2003"
    );

    // Zero amount rejected
    await assert.rejects(() =>
      prisma.transaction.create({
        data: {
          userId: user.id,
          type: "expense",
          title: "Zero",
          amountPaise: 0n,
          category: "Food",
          date: new Date("2026-12-05T00:00:00.000Z")
        }
      })
    );

    // Negative amount rejected
    await assert.rejects(() =>
      prisma.transaction.create({
        data: {
          userId: user.id,
          type: "expense",
          title: "Negative",
          amountPaise: -500n,
          category: "Food",
          date: new Date("2026-12-05T00:00:00.000Z")
        }
      })
    );
  });

  it("enforces budget uniqueness, constraints, and preserves transactions on budget delete", async () => {
    const userA = await createOwnedUser({
      fullName: "User A",
      email: uniqueEmail("usera"),
      passwordHash: "h1"
    });
    const userB = await createOwnedUser({
      fullName: "User B",
      email: uniqueEmail("userb"),
      passwordHash: "h2"
    });

    const decMonth = new Date("2026-12-01T00:00:00.000Z");
    const novMonth = new Date("2026-11-01T00:00:00.000Z");

    const budgetA = await prisma.budget.create({
      data: { userId: userA.id, category: "Food", month: decMonth, amountPaise: 500000n }
    });
    assert.equal(budgetA.amountPaise, 500000n);

    // Duplicate for same user, category, month rejected
    await assert.rejects(
      () =>
        prisma.budget.create({
          data: { userId: userA.id, category: "Food", month: decMonth, amountPaise: 300000n }
        }),
      (err) => err.code === "P2002"
    );

    // Identical category and month allowed for different user
    const budgetB = await prisma.budget.create({
      data: { userId: userB.id, category: "Food", month: decMonth, amountPaise: 400000n }
    });
    assert.ok(budgetB.id);

    // Different month allowed for same user
    const budgetNov = await prisma.budget.create({
      data: { userId: userA.id, category: "Food", month: novMonth, amountPaise: 450000n }
    });
    assert.ok(budgetNov.id);

    // Invalid budget amount (<= 0) rejected
    await assert.rejects(() =>
      prisma.budget.create({
        data: { userId: userA.id, category: "Travel", month: decMonth, amountPaise: 0n }
      })
    );

    // Invalid budget month (not 1st day of month) rejected
    await assert.rejects(() =>
      prisma.budget.create({
        data: {
          userId: userA.id,
          category: "Travel",
          month: new Date("2026-12-15T00:00:00.000Z"),
          amountPaise: 100000n
        }
      })
    );

    // Deleting a budget must NOT delete transactions
    const tx = await prisma.transaction.create({
      data: {
        userId: userA.id,
        type: "expense",
        title: "Dinner",
        amountPaise: 50000n,
        category: "Food",
        date: new Date("2026-12-10T00:00:00.000Z")
      }
    });

    await prisma.budget.delete({ where: { id: budgetA.id } });
    const remainingTx = await prisma.transaction.findUnique({ where: { id: tx.id } });
    assert.ok(remainingTx);
    assert.equal(remainingTx.id, tx.id);
  });

  it("enforces unique token hashes and expiration constraints on sessions and tokens", async () => {
    const user = await createOwnedUser({
      fullName: "Token User",
      email: uniqueEmail("tokens")
    });

    const created = new Date("2026-12-01T00:00:00.000Z");
    const validExp = new Date("2026-12-02T00:00:00.000Z");
    const invalidExp = new Date("2026-11-30T00:00:00.000Z");

    const sessHash1 = `sess-${SUITE_RUN_ID}-${randomUUID()}`;
    const sessHash2 = `sess-${SUITE_RUN_ID}-${randomUUID()}`;
    await prisma.session.create({
      data: { userId: user.id, tokenHash: sessHash1, createdAt: created, expiresAt: validExp }
    });
    await assert.rejects(
      () =>
        prisma.session.create({
          data: { userId: user.id, tokenHash: sessHash1, createdAt: created, expiresAt: validExp }
        }),
      (err) => err.code === "P2002"
    );
    await assert.rejects(() =>
      prisma.session.create({
        data: { userId: user.id, tokenHash: sessHash2, createdAt: created, expiresAt: invalidExp }
      })
    );

    const verifyHash1 = `verify-${SUITE_RUN_ID}-${randomUUID()}`;
    const verifyHash2 = `verify-${SUITE_RUN_ID}-${randomUUID()}`;
    await prisma.emailVerificationToken.create({
      data: { userId: user.id, tokenHash: verifyHash1, createdAt: created, expiresAt: validExp }
    });
    await assert.rejects(() =>
      prisma.emailVerificationToken.create({
        data: { userId: user.id, tokenHash: verifyHash1, createdAt: created, expiresAt: validExp }
      })
    );
    await assert.rejects(() =>
      prisma.emailVerificationToken.create({
        data: { userId: user.id, tokenHash: verifyHash2, createdAt: created, expiresAt: invalidExp }
      })
    );

    const resetHash1 = `reset-${SUITE_RUN_ID}-${randomUUID()}`;
    const resetHash2 = `reset-${SUITE_RUN_ID}-${randomUUID()}`;
    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash: resetHash1, createdAt: created, expiresAt: validExp }
    });
    await assert.rejects(() =>
      prisma.passwordResetToken.create({
        data: { userId: user.id, tokenHash: resetHash2, createdAt: created, expiresAt: invalidExp }
      })
    );
  });

  it("GET /api/ready returns 200 when database is reachable and 503 when unavailable", async () => {
    const readyApp = createApp({
      readinessChecker: () => checkDatabaseReadiness(prisma)
    });
    const okRes = await request(readyApp).get("/api/ready");
    assert.equal(okRes.status, 200);
    assert.deepEqual(okRes.body, { status: "ready", database: "connected" });

    const downApp = createApp({
      readinessChecker: async () => false
    });
    const downRes = await request(downApp).get("/api/ready");
    assert.equal(downRes.status, 503);
    assert.deepEqual(downRes.body, { status: "not_ready", database: "unavailable" });
  });
});
