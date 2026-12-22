import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import healthRouter, { createHealthRouter } from "./routes/health.routes.js";
import { createAuthRouter } from "./routes/auth.routes.js";
import { createUsersRouter } from "./routes/users.routes.js";
import { createTransactionsRouter } from "./routes/transactions.routes.js";
import { createBudgetsRouter } from "./routes/budgets.routes.js";
import { createDashboardRouter } from "./routes/dashboard.routes.js";
import { createAnalyticsRouter } from "./routes/analytics.routes.js";
import { notFoundHandler } from "./middleware/not-found.js";
import { errorHandler } from "./middleware/error-handler.js";
import { getPrismaClient } from "./config/database.js";
import { getAuthConfig } from "./config/auth.js";
import { validateEmailConfig } from "./config/email.js";
import { createEmailService } from "./services/email.service.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, "../..", "frontend");

export function createApp({
  readinessChecker,
  prisma,
  authConfig,
  emailConfig,
  emailService,
  trustProxy
} = {}) {
  const app = express();
  const resolvedAuthConfig = authConfig || getAuthConfig();
  const resolvedPrisma = prisma || getPrismaClient();
  const resolvedTrustProxy =
    trustProxy !== undefined
      ? trustProxy
      : resolvedAuthConfig.trustProxy !== undefined
        ? resolvedAuthConfig.trustProxy
        : resolvedAuthConfig.nodeEnv === "production"
          ? 1
          : false;
  app.set("trust proxy", resolvedTrustProxy);

  const resolvedEmailService =
    emailService ||
    createEmailService({
      emailConfig: emailConfig || validateEmailConfig(process.env)
    });

  // Security headers with CSP tailored to local assets and Chart.js inline canvas styles
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          styleSrcAttr: ["'unsafe-inline'"],
          imgSrc: ["'self'", "data:"],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"]
        }
      }
    })
  );

  // Parse JSON payloads with a bounded body size and parse cookies
  app.use(express.json({ limit: "100kb" }));
  app.use(cookieParser());

  // API routes (/api/health, /api/ready, /api/auth/*, /api/transactions/*, and /api/budgets/*)
  app.use("/api", readinessChecker ? createHealthRouter(readinessChecker) : healthRouter);
  app.use(
    "/api/auth",
    createAuthRouter({
      prisma: resolvedPrisma,
      authConfig: resolvedAuthConfig,
      emailService: resolvedEmailService
    })
  );
  app.use("/api/users", createUsersRouter({ prisma: resolvedPrisma, authConfig: resolvedAuthConfig }));
  app.use(
    "/api/transactions",
    createTransactionsRouter({
      prisma: resolvedPrisma,
      authConfig: resolvedAuthConfig,
      businessTimezone: resolvedAuthConfig.businessTimezone
    })
  );
  app.use(
    "/api/budgets",
    createBudgetsRouter({
      prisma: resolvedPrisma,
      authConfig: resolvedAuthConfig,
      businessTimezone: resolvedAuthConfig.businessTimezone
    })
  );
  app.use(
    "/api/dashboard",
    createDashboardRouter({
      prisma: resolvedPrisma,
      authConfig: resolvedAuthConfig,
      businessTimezone: resolvedAuthConfig.businessTimezone
    })
  );
  app.use(
    "/api/analytics",
    createAnalyticsRouter({
      prisma: resolvedPrisma,
      authConfig: resolvedAuthConfig,
      businessTimezone: resolvedAuthConfig.businessTimezone
    })
  );

  // Unknown API routes must return 404 JSON rather than falling through to frontend HTML
  app.use("/api", notFoundHandler);

  // Serve existing frontend static files from same origin
  app.use(express.static(FRONTEND_DIR));

  app.get("/login", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(FRONTEND_DIR, "login.html"));
  });

  app.get("/register", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(FRONTEND_DIR, "register.html"));
  });

  app.get("/verify-email", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    res.sendFile(path.join(FRONTEND_DIR, "verify-email.html"));
  });

  app.get("/resend-verification", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(FRONTEND_DIR, "resend-verification.html"));
  });

  app.get("/forgot-password", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(FRONTEND_DIR, "forgot-password.html"));
  });

  app.get("/reset-password", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.set("Referrer-Policy", "no-referrer");
    res.sendFile(path.join(FRONTEND_DIR, "reset-password.html"));
  });

  app.get("/", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.sendFile(path.join(FRONTEND_DIR, "index.html"));
  });

  // Centralized error handler
  app.use(errorHandler);

  return app;
}

const app = createApp();
export default app;
