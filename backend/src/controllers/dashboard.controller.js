import { z } from "zod";
import { getDashboardData } from "../services/dashboard.service.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

const dashboardQuerySchema = z.strictObject({});

export function createDashboardController({
  prisma,
  businessTimezone = DEFAULT_BUSINESS_TIMEZONE
}) {
  async function getDashboard(req, res, next) {
    const parsedQuery = dashboardQuerySchema.safeParse(req.query);
    if (!parsedQuery.success) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Dashboard does not accept query parameters."
        }
      });
    }

    try {
      const userId = req.auth.user.id;
      const data = await getDashboardData(userId, { prisma, businessTimezone });
      res.set("Cache-Control", "no-store");
      return res.status(200).json(data);
    } catch (error) {
      if (
        error?.code === "P1001" ||
        error?.code === "P1002" ||
        error?.code === "P1008" ||
        error?.name === "PrismaClientInitializationError"
      ) {
        return res.status(503).json({
          error: {
            code: "DATABASE_UNAVAILABLE",
            message: "Database is temporarily unavailable. Please try again."
          }
        });
      }
      return next(error);
    }
  }

  return { getDashboard };
}
