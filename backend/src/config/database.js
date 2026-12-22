import { PrismaClient } from "@prisma/client";
import { loadEnvFile } from "./env.js";

let prismaInstance = null;

/**
 * Return a reusable PrismaClient singleton without eagerly connecting on import.
 */
export function getPrismaClient() {
  if (!prismaInstance) {
    loadEnvFile();
    prismaInstance = new PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
    });
  }
  return prismaInstance;
}

/**
 * Execute a lightweight connectivity check against PostgreSQL.
 * Never logs credentials or full connection strings.
 */
export async function checkDatabaseReadiness(client = getPrismaClient()) {
  try {
    await client.$queryRaw`SELECT 1`;
    return true;
  } catch (error) {
    console.error(`[Database] Readiness check failed (${error?.code || error?.name || "Error"}).`);
    return false;
  }
}

/**
 * Gracefully disconnect the PrismaClient singleton if initialized.
 */
export async function disconnectDatabase() {
  if (prismaInstance) {
    try {
      await prismaInstance.$disconnect();
    } catch (error) {
      console.error(`[Database] Error during disconnect (${error?.name || "Error"}).`);
    } finally {
      prismaInstance = null;
    }
  }
}
