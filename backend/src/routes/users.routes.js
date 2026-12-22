import { Router } from "express";
import { createAuthMiddleware } from "../middleware/auth.middleware.js";
import { createCsrfMiddleware } from "../middleware/csrf.middleware.js";
import { createUsersController } from "../controllers/users.controller.js";

export function createUsersRouter({ prisma, authConfig }) {
  const router = Router();
  const { requireAuth } = createAuthMiddleware({ prisma, authConfig });
  const { verifyCsrf } = createCsrfMiddleware({ authConfig });
  const controller = createUsersController({ prisma });

  router.use(requireAuth);

  router.get("/me", controller.getMe);
  router.patch("/me", verifyCsrf, controller.updateMe);
  router.patch("/me/preferences", verifyCsrf, controller.updatePreferences);

  return router;
}
