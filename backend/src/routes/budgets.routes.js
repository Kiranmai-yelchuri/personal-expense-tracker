import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { createCsrfMiddleware } from "../middleware/csrf.middleware.js";
import { createBudgetsController } from "../controllers/budgets.controller.js";

export function createBudgetsRouter({ prisma, authConfig, businessTimezone }) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({ prisma, authConfig });
  const { verifyCsrf } = createCsrfMiddleware({ authConfig });
  const controller = createBudgetsController({ prisma, businessTimezone });

  router.use(requireAuth);

  router.get("/", controller.list);
  router.post("/", verifyCsrf, controller.create);
  router.get("/:id", controller.getById);
  router.patch("/:id", verifyCsrf, controller.update);
  router.delete("/:id", verifyCsrf, controller.remove);

  return router;
}
