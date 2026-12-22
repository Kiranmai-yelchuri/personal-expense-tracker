import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { CATEGORIES_BY_TYPE, STORED_PAYMENT_METHODS } from "../src/config/transactions.js";
import { parseRupeesToPaise } from "../src/utils/money.js";
import { parseDateOnlyToUtcMidnight } from "../src/utils/dates.js";
import { getDashboardData } from "../src/services/dashboard.service.js";
import { getAnalyticsData } from "../src/services/analytics.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MANUAL_ENV_PATH = path.resolve(__dirname, "../.env.manual-test");

dotenv.config({ path: MANUAL_ENV_PATH, override: true, quiet: true });

const dbUrl = process.env.DATABASE_URL;
if (!dbUrl) {
  console.error("Error: DATABASE_URL is not configured in backend/.env.manual-test");
  process.exit(1);
}

const parsedUrl = new URL(dbUrl);
const dbName = parsedUrl.pathname.replace(/^\//, "");
const dbRole = decodeURIComponent(parsedUrl.username);

if (dbName !== "expense_tracker_test" || dbRole !== "expense_tracker_test_user") {
  console.error(
    `Refusing to run: expected database "expense_tracker_test" and role "expense_tracker_test_user", got "${dbName}" / "${dbRole}".`
  );
  process.exit(1);
}

const accountAEmail = (process.env.MANUAL_TEST_EMAIL || "manual.verified.tester@manualtest.local")
  .trim()
  .toLowerCase();
const accountBEmail = (process.env.MANUAL_TEST_2_EMAIL || "manual.verified.tester2@manualtest.local")
  .trim()
  .toLowerCase();

const PHASE17_DATASET = [
  { date: "2026-12-01", title: "Dec Salary", type: "income", category: "Salary", amount: "25000.00", paymentMethod: "Bank Transfer" },
  { date: "2026-12-02", title: "Groceries", type: "expense", category: "Food", amount: "1000.00", paymentMethod: "Cash" },
  { date: "2026-12-03", title: "Restaurant", type: "expense", category: "Food", amount: "650.75", paymentMethod: "UPI" },
  { date: "2026-12-04", title: "Bus Fare", type: "expense", category: "Travel", amount: "200.00", paymentMethod: "UPI" },
  { date: "2026-12-05", title: "Electricity Bill", type: "expense", category: "Bills", amount: "1500.00", paymentMethod: null },
  { date: "2026-12-06", title: "Medicines", type: "expense", category: "Health", amount: "300.00", paymentMethod: "Debit Card" },
  { date: "2026-12-07", title: "Course Fee", type: "expense", category: "Education", amount: "250.00", paymentMethod: "UPI" },
  { date: "2026-12-08", title: "Stationery", type: "expense", category: "Shopping", amount: "150.00", paymentMethod: "Credit Card" },
  { date: "2026-12-09", title: "Movie Ticket", type: "expense", category: "Entertainment", amount: "99.00", paymentMethod: "Cash" },
  { date: "2026-11-15", title: "Nov Bonus", type: "income", category: "Other", amount: "5000.00", paymentMethod: "Bank Transfer" },
  { date: "2026-09-10", title: "Sep Trip", type: "expense", category: "Travel", amount: "400.00", paymentMethod: "Cash" }
];

function validateDataset(items) {
  return items.map((item) => {
    const allowedCategories = CATEGORIES_BY_TYPE[item.type];
    if (!allowedCategories || !allowedCategories.includes(item.category)) {
      throw new Error(`Invalid category "${item.category}" for type "${item.type}".`);
    }
    if (item.paymentMethod !== null && !STORED_PAYMENT_METHODS.includes(item.paymentMethod)) {
      throw new Error(`Invalid paymentMethod "${item.paymentMethod}".`);
    }
    const money = parseRupeesToPaise(item.amount);
    if (!money.ok) {
      throw new Error(`Invalid amount "${item.amount}": ${money.error}`);
    }
    return {
      ...item,
      amountPaise: money.paise,
      dateUtc: parseDateOnlyToUtcMidnight(item.date)
    };
  });
}

const mode = process.argv[2];
if (mode !== "--setup" && mode !== "--cleanup") {
  console.error("Usage: node scripts/manual-phase17-fixture.mjs [--setup | --cleanup]");
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: { db: { url: dbUrl } }
});

async function runSetup() {
  const validated = validateDataset(PHASE17_DATASET);

  const accountA = await prisma.user.findUnique({
    where: { email: accountAEmail },
    select: { id: true, email: true }
  });
  const accountB = await prisma.user.findUnique({
    where: { email: accountBEmail },
    select: { id: true, email: true }
  });

  if (!accountA || !accountB) {
    console.error(
      "Error: Both manual accounts must exist first. Run `npm run manual:fixture:setup` before `npm run manual:phase17:setup`."
    );
    process.exit(1);
  }

  let createdCount = 0;
  let skippedCount = 0;

  for (const item of validated) {
    const existing = await prisma.transaction.findFirst({
      where: {
        userId: accountA.id,
        date: item.dateUtc,
        type: item.type,
        title: item.title,
        category: item.category,
        amountPaise: item.amountPaise,
        paymentMethod: item.paymentMethod
      },
      select: { id: true }
    });

    if (existing) {
      skippedCount += 1;
      continue;
    }

    await prisma.transaction.create({
      data: {
        userId: accountA.id,
        date: item.dateUtc,
        type: item.type,
        title: item.title,
        category: item.category,
        amountPaise: item.amountPaise,
        paymentMethod: item.paymentMethod,
        notes: "Phase 17 deterministic fixture"
      }
    });
    createdCount += 1;
  }

  const [accountATotal, accountBTotal] = await Promise.all([
    prisma.transaction.count({ where: { userId: accountA.id } }),
    prisma.transaction.count({ where: { userId: accountB.id } })
  ]);

  console.log(
    `[Phase 17 Fixture] Seeded Account A (${accountA.email}): created=${createdCount}, skipped=${skippedCount}, totalTx=${accountATotal}`
  );
  console.log(
    `[Phase 17 Fixture] Account B (${accountB.email}) totalTx=${accountBTotal} (kept empty)`
  );

  // Independently verify calculations via Dashboard & Analytics services (reference date: 2026-12-09 IST)
  const refDate = new Date("2026-12-09T12:00:00.000Z");
  const [dash, decAnalytics, allAnalytics] = await Promise.all([
    getDashboardData(accountA.id, { prisma, businessTimezone: "Asia/Kolkata", now: refDate }),
    getAnalyticsData(accountA.id, { period: "current_month" }, { prisma, businessTimezone: "Asia/Kolkata", now: refDate }),
    getAnalyticsData(accountA.id, { period: "all_time" }, { prisma, businessTimezone: "Asia/Kolkata", now: refDate })
  ]);

  console.log("[Phase 17 Fixture Verification]", JSON.stringify({
    dashboardSummary: dash.summary,
    dashboardMonthlyOverview: dash.monthlyOverview,
    recentTitles: dash.recentTransactions.map((t) => t.title),
    decemberAnalytics: {
      summary: decAnalytics.summary,
      insights: decAnalytics.insights,
      paymentMethodBreakdown: decAnalytics.paymentMethodBreakdown
    },
    allTimeAnalytics: {
      summary: allAnalytics.summary,
      insights: allAnalytics.insights
    }
  }, null, 2));
}

async function runCleanup() {
  const accountA = await prisma.user.findUnique({
    where: { email: accountAEmail },
    select: { id: true, email: true }
  });

  if (!accountA) {
    console.log(`[Phase 17 Fixture] Account A (${accountAEmail}) not found in "${dbName}".`);
    return;
  }

  const deleted = await prisma.transaction.deleteMany({
    where: {
      userId: accountA.id,
      notes: "Phase 17 deterministic fixture"
    }
  });

  console.log(
    `[Phase 17 Fixture] Deleted ${deleted.count} Phase 17 fixture transactions for ${accountA.email} in "${dbName}".`
  );
}

try {
  await prisma.$connect();
  if (mode === "--setup") {
    await runSetup();
  } else {
    await runCleanup();
  }
} finally {
  await prisma.$disconnect();
}
