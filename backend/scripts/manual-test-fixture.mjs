import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { PrismaClient } from "@prisma/client";
import { hashPassword } from "../src/services/password.service.js";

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

const fixtureEmail = (process.env.MANUAL_TEST_EMAIL || "manual.verified.tester@manualtest.local")
  .trim()
  .toLowerCase();
const fixtureName = (process.env.MANUAL_TEST_NAME || "Manual Verified Tester").trim();
const fixturePassword = process.env.MANUAL_TEST_PASSWORD;

const fixture2Email = (process.env.MANUAL_TEST_2_EMAIL || "manual.verified.tester2@manualtest.local")
  .trim()
  .toLowerCase();
const fixture2Name = (process.env.MANUAL_TEST_2_NAME || "Manual Verified Tester Two").trim();
const fixture2Password = process.env.MANUAL_TEST_2_PASSWORD;

const args = process.argv.slice(2);
const mode = args[0];
const isDryRun = args.includes("--dry-run");
const cleanupEmailsArg = args.find((a) => a.startsWith("--cleanup-emails="));

if (
  mode !== "--setup" &&
  mode !== "--setup-second" &&
  mode !== "--cleanup" &&
  !cleanupEmailsArg
) {
  console.error(
    "Usage: node scripts/manual-test-fixture.mjs [--setup | --setup-second | --cleanup | --cleanup-emails=a@b,c@d [--dry-run]]"
  );
  process.exit(1);
}

const prisma = new PrismaClient({
  datasources: { db: { url: dbUrl } }
});

async function upsertManualUser({ name, email, password, label }) {
  if (!password) {
    console.error(`Error: Password for ${label} (${email}) must be set in backend/.env.manual-test`);
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const now = new Date();

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      fullName: name,
      passwordHash,
      emailVerifiedAt: now,
      themePreference: "light"
    },
    create: {
      fullName: name,
      email,
      passwordHash,
      emailVerifiedAt: now,
      themePreference: "light"
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      emailVerifiedAt: true,
      themePreference: true
    }
  });

  await prisma.session.updateMany({
    where: { userId: user.id, revokedAt: null },
    data: { revokedAt: now }
  });

  console.log(
    `[Manual Fixture] ${label} ready in "${dbName}" (role="${dbRole}"): id=${user.id}, email=${user.email}, verified=true, theme=${user.themePreference}`
  );
}

async function runSetup() {
  await upsertManualUser({
    name: fixtureName,
    email: fixtureEmail,
    password: fixturePassword,
    label: "Account 1"
  });

  if (fixture2Password) {
    await upsertManualUser({
      name: fixture2Name,
      email: fixture2Email,
      password: fixture2Password,
      label: "Account 2"
    });
  }
}

async function runSetupSecond() {
  await upsertManualUser({
    name: fixture2Name,
    email: fixture2Email,
    password: fixture2Password,
    label: "Account 2"
  });
}

async function deleteManualUserByEmail(email) {
  const existing = await prisma.user.findUnique({
    where: { email },
    select: { id: true }
  });

  if (!existing) {
    console.log(`[Manual Fixture] No record found for ${email} in "${dbName}".`);
    return;
  }

  await prisma.passwordResetToken.deleteMany({ where: { userId: existing.id } });
  await prisma.emailVerificationToken.deleteMany({ where: { userId: existing.id } });
  await prisma.session.deleteMany({ where: { userId: existing.id } });
  await prisma.budget.deleteMany({ where: { userId: existing.id } });
  await prisma.transaction.deleteMany({ where: { userId: existing.id } });
  await prisma.user.delete({ where: { id: existing.id } });

  console.log(
    `[Manual Fixture] Deleted manual test user (${email}) and owned sessions/records from "${dbName}".`
  );
}

async function runCleanup() {
  await deleteManualUserByEmail(fixtureEmail);
  if (fixture2Email !== fixtureEmail) {
    await deleteManualUserByEmail(fixture2Email);
  }
}

async function runScopedEmailCleanup(rawList, dryRun) {
  const emails = rawList
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (emails.length === 0) {
    console.error("Error: --cleanup-emails requires at least one explicit email address.");
    process.exit(1);
  }

  for (const email of emails) {
    if (dryRun) {
      const existing = await prisma.user.findUnique({
        where: { email },
        select: { id: true, email: true }
      });
      if (!existing) {
        console.log(`[Manual Fixture][Dry Run] No record found for ${email} in "${dbName}".`);
      } else {
        console.log(
          `[Manual Fixture][Dry Run] Would delete explicit test user ${existing.email} (id=${existing.id}) from "${dbName}".`
        );
      }
    } else {
      await deleteManualUserByEmail(email);
    }
  }
}

try {
  await prisma.$connect();
  if (cleanupEmailsArg) {
    await runScopedEmailCleanup(cleanupEmailsArg.slice("--cleanup-emails=".length), isDryRun);
  } else if (mode === "--setup") {
    await runSetup();
  } else if (mode === "--setup-second") {
    await runSetupSecond();
  } else {
    await runCleanup();
  }
} finally {
  await prisma.$disconnect();
}
