import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { createDashboardController } from "../controllers/dashboard.controller.js";

export function createDashboardRouter({ prisma, authConfig, businessTimezone }) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({ prisma, authConfig });
  const controller = createDashboardController({ prisma, businessTimezone });

  router.use(requireAuth);
  router.get("/", controller.getDashboard);

  return router;
}
