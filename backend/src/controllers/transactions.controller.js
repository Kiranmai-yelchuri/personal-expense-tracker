import {
  uuidParamSchema,
  buildCreateTransactionSchema,
  buildUpdateTransactionSchema,
  listTransactionsQuerySchema
} from "../validators/transactions.validators.js";
import {
  TransactionError,
  createTransaction,
  listTransactions,
  getTransactionById,
  updateTransaction,
  deleteTransaction
} from "../services/transactions.service.js";
import { DEFAULT_BUSINESS_TIMEZONE } from "../config/transactions.js";

function sendValidationError(res, zodError) {
  const firstIssue = zodError.issues?.[0];
  return res.status(400).json({
    error: {
      code: "VALIDATION_ERROR",
      message: firstIssue?.message || "Invalid transaction data."
    }
  });
}

function handleControllerError(res, next, error) {
  if (error instanceof TransactionError) {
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
        code: "TRANSACTION_CONFLICT",
        message: "Transaction was modified concurrently. Please retry."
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

export function createTransactionsController({
  prisma,
  businessTimezone = DEFAULT_BUSINESS_TIMEZONE
}) {
  const createSchema = buildCreateTransactionSchema(businessTimezone);
  const updateSchema = buildUpdateTransactionSchema(businessTimezone);

  async function create(req, res, next) {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const transaction = await createTransaction(userId, parsed.data, { prisma });
      res.set("Cache-Control", "no-store");
      res.set("Location", `/api/transactions/${transaction.id}`);
      return res.status(201).json({ transaction });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function list(req, res, next) {
    const parsed = listTransactionsQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      return sendValidationError(res, parsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const result = await listTransactions(userId, parsed.data, { prisma });
      res.set("Cache-Control", "no-store");
      return res.status(200).json(result);
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function getById(req, res, next) {
    const paramsParsed = uuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const transaction = await getTransactionById(userId, paramsParsed.data.id, { prisma });
      res.set("Cache-Control", "no-store");
      return res.status(200).json({ transaction });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function update(req, res, next) {
    const paramsParsed = uuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    const bodyParsed = updateSchema.safeParse(req.body);
    if (!bodyParsed.success) {
      return sendValidationError(res, bodyParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      const transaction = await updateTransaction(
        userId,
        paramsParsed.data.id,
        bodyParsed.data,
        { prisma, businessTimezone }
      );
      res.set("Cache-Control", "no-store");
      return res.status(200).json({ transaction });
    } catch (error) {
      return handleControllerError(res, next, error);
    }
  }

  async function remove(req, res, next) {
    const paramsParsed = uuidParamSchema.safeParse(req.params);
    if (!paramsParsed.success) {
      return sendValidationError(res, paramsParsed.error);
    }

    try {
      const userId = req.auth.user.id;
      await deleteTransaction(userId, paramsParsed.data.id, { prisma });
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
