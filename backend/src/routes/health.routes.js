import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Router } from "express";
import { checkDatabaseReadiness } from "../config/database.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getPackageVersion() {
  try {
    const pkgPath = path.resolve(__dirname, "../../package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    return typeof pkg.version === "string" && pkg.version.trim() ? pkg.version : "1.0.0";
  } catch {
    return "1.0.0";
  }
}

const APP_VERSION = getPackageVersion();

export function createHealthRouter(readinessChecker = checkDatabaseReadiness) {
  const router = Router();

  router.get("/health", (req, res) => {
    res.status(200).json({
      status: "ok",
      service: "personal-expense-tracker",
      version: APP_VERSION
    });
  });

  router.get("/ready", async (req, res) => {
    const isConnected = await readinessChecker();
    if (isConnected) {
      return res.status(200).json({
        status: "ready",
        database: "connected"
      });
    }
    return res.status(503).json({
      status: "not_ready",
      database: "unavailable"
    });
  });

  return router;
}

export default createHealthRouter();
