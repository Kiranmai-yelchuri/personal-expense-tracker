import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { createAnalyticsController } from "../controllers/analytics.controller.js";

export function createAnalyticsRouter({ prisma, authConfig, businessTimezone }) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({ prisma, authConfig });
  const controller = createAnalyticsController({ prisma, businessTimezone });

  router.use(requireAuth);
  router.get("/", controller.getAnalytics);

  return router;
}
