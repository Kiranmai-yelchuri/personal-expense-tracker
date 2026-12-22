import { analyticsQuerySchema } from "../validators/analytics.validators.js";
import { getAnalyticsData } from "../services/analytics.service.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

export function createAnalyticsController({
  prisma,
  businessTimezone = DEFAULT_BUSINESS_TIMEZONE
}) {
  async function getAnalytics(req, res, next) {
    const parsed = analyticsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues?.[0];
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: firstIssue?.message || "Invalid analytics query parameters."
        }
      });
    }

    try {
      const userId = req.auth.user.id;
      const data = await getAnalyticsData(userId, parsed.data, { prisma, businessTimezone });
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

  return { getAnalytics };
}
