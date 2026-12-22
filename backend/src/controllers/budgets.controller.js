import {
  budgetUuidParamSchema,
  createBudgetSchema,
  updateBudgetSchema,
  buildListBudgetsQuerySchema
} from "../validators/budgets.validators.js";
import {
  BudgetError,
  createBudget,
  listBudgets,
  getBudgetById,
  updateBudget,
  deleteBudget
} from "../services/budgets.service.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

function sendValidationError(res, zodError) {
  const firstIssue = zodError.issues?.[0];
  return res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: firstIssue?.message || "Invalid budget data."
    }
  });
}

function handleControllerError(res, next, error) {
  if (error instanceof BudgetError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message
      }
    });
  }

  if (error?.code === "P2034") {
    return res.status(409).json({
      error: {
        code: "BUDGET_CONFLICT",
        message: "Budget was modified concurrently. Please retry."
      }
    });
  }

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

export function createBudgetsController({
  prisma,
  businessTimezone = DEFAULT_BUSINESS_TIMEZONE
}) {
  const listQuerySchema = buildListBudgetsQuerySchema(businessTimezone);

  async function create(req, res, next) {
    const parsed = createBudgetSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const budget = await createBudget(userId, parsed.data, { prisma });
      res.set("Cache-Control", "no-store");
      res.set("Location", `/api/budgets/${budget.id}`);
      return res.status(201).json({ budget });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function list(req, res, next) {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const result = await listBudgets(userId, parsed.data, { prisma });
      res.set("Cache-Control", "no-store");
      return res.status(200).json(result);
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function getById(req, res, next) {
    const paramsParsed = budgetUuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const budget = await getBudgetById(userId, paramsParsed.data.id, { prisma });
      res.set("Cache-Control", "no-store");
      return res.status(200).json({ budget });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function update(req, res, next) {
    const paramsParsed = budgetUuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    const bodyParsed = updateBudgetSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return sendValidationError(res, bodyParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const budget = await updateBudget(
        userId,
        paramsParsed.data.id,
        bodyParsed.data,
        { prisma }
      );
      res.set("Cache-Control", "no-store");
      return res.status(200).json({ budget });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function remove(req, res, next) {
    const paramsParsed = budgetUuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      await deleteBudget(userId, paramsParsed.data.id, { prisma });
      res.set("Cache-Control", "no-store");
      return res.status(204).send();
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  return {
    create,
    list,
    getById,
    update,
    remove
  };
}
