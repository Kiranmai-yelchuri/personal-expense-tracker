import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MANUAL_ENV_PATH = path.resolve(__dirname, "../.env.manual-test");

dotenv.config({ path: MANUAL_ENV_PATH, override: true, quiet: true });

const parsedUrl = new URL(process.env.DATABASE_URL || "");
const dbName = parsedUrl.pathname.replace(/^\//, "");
const dbRole = decodeURIComponent(parsedUrl.username);

if (dbName !== "expense_tracker_test" || dbRole !== "expense_tracker_test_user") {
  console.error(
    `Refusing to start manual test server: expected "expense_tracker_test" / "expense_tracker_test_user", got "${dbName}" / "${dbRole}".`
  );
  process.exit(1);
}

const { default: app } = await import("../src/app.js");
const { getEnvConfig } = await import("../src/config/env.js");
const { disconnectDatabase } = await import("../src/config/database.js");

const env = getEnvConfig();

const server = app.listen(env.port, env.host, () => {
  console.log(
    `[Manual Test Server] Running at http://${env.host}:${env.port} (database="${dbName}", role="${dbRole}")`
  );
});

server.on("error", (error) => {
  console.error(`[Manual Test Server] Startup error: ${error.code || error.message}`);
  process.exit(1);
});

async function shutdown(signal) {
  console.log(`[Manual Test Server] Received ${signal}. Closing...`);
  server.close(async () => {
    await disconnectDatabase();
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
