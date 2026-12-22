import {
  CATEGORIES_BY_TYPE,
  PAGE_SIZE,
  DEFAULT_BUSINESS_TIMEZONE
} from "../config/transactions.js";
import { parseDateOnlyToUtcMidnight, formatDateOnly, isFutureBusinessDate } from "../utils/dates.js";
import { formatPaiseToRupees } from "../utils/money.js";
import { serializeTransaction } from "../utils/transaction-serializer.js";
import { runWithSerializationRetry } from "../utils/prisma-retry.js";

export class TransactionError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "TransactionError";
    this.status = status;
    this.code = code;
  }
}

const SORT_ORDER_BY = Object.freeze({
  date_desc: [{ date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
  date_asc: [{ date: "asc" }, { createdAt: "asc" }, { id: "asc" }],
  amount_desc: [{ amountPaise: "desc" }, { date: "desc" }, { createdAt: "desc" }, { id: "asc" }],
  amount_asc: [{ amountPaise: "asc" }, { date: "asc" }, { createdAt: "asc" }, { id: "asc" }]
});

function buildListWhereClause(userId, filters) {
  const where = { userId };

  if (filters.type) {
    where.type = filters.type;
  }

  if (filters.category) {
    where.category = filters.category;
  }

  if (filters.paymentMethod) {
    where.paymentMethod =
      filters.paymentMethod === "Not specified" ? null : filters.paymentMethod;
  }

  if (filters.from || filters.to) {
    where.date = {};
    if (filters.from) {
      where.date.gte = parseDateOnlyToUtcMidnight(filters.from);
    }
    if (filters.to) {
      where.date.lte = parseDateOnlyToUtcMidnight(filters.to);
    }
  }

  if (filters.search) {
    where.OR = [
      { title: { contains: filters.search, mode: "insensitive" } },
      { notes: { contains: filters.search, mode: "insensitive" } }
    ];
  }

  return where;
}

export async function createTransaction(userId, data, { prisma }) {
  const created = await prisma.transaction.create({
    data: {
      userId,
      type: data.type,
      title: data.title,
      amountPaise: data.amountPaise,
      category: data.category,
      date: parseDateOnlyToUtcMidnight(data.date),
      paymentMethod: data.paymentMethod,
      notes: data.notes
    }
  });

  return serializeTransaction(created);
}

export async function listTransactions(userId, query, { prisma }) {
  const where = buildListWhereClause(userId, query);
  const orderBy = SORT_ORDER_BY[query.sort] || SORT_ORDER_BY.date_desc;
  const skip = (query.page - 1) * PAGE_SIZE;

  const [rows, totalItems, incomeAgg, expenseAgg] = await prisma.$transaction(
    async (txClient) => {
      const fetchedRows = await txClient.transaction.findMany({
        where,
        orderBy,
        skip,
        take: PAGE_SIZE
      });

      const count = await txClient.transaction.count({ where });

      const inc =
        query.type === "expense"
          ? { _sum: { amountPaise: 0n } }
          : await txClient.transaction.aggregate({
              where: { ...where, type: "income" },
              _sum: { amountPaise: true }
            });

      const exp =
        query.type === "income"
          ? { _sum: { amountPaise: 0n } }
          : await txClient.transaction.aggregate({
              where: { ...where, type: "expense" },
              _sum: { amountPaise: true }
            });

      return [fetchedRows, count, inc, exp];
    },
    { isolationLevel: "RepeatableRead" }
  );

  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / PAGE_SIZE);
  const totalIncomePaise = incomeAgg?._sum?.amountPaise ?? 0n;
  const totalExpensesPaise = expenseAgg?._sum?.amountPaise ?? 0n;
  const balancePaise = totalIncomePaise - totalExpensesPaise;

  return {
    transactions: rows.map(serializeTransaction),
    pagination: {
      page: query.page,
      pageSize: PAGE_SIZE,
      totalItems,
      totalPages,
      hasNextPage: totalPages > 0 && query.page < totalPages,
      hasPreviousPage: totalPages > 0 && query.page > 1
    },
    summary: {
      totalIncome: formatPaiseToRupees(totalIncomePaise),
      totalExpenses: formatPaiseToRupees(totalExpensesPaise),
      balance: formatPaiseToRupees(balancePaise),
      transactionCount: totalItems
    }
  };
}

export async function getTransactionById(userId, transactionId, { prisma }) {
  const record = await prisma.transaction.findFirst({
    where: { id: transactionId, userId }
  });

  if (!record) {
    throw new TransactionError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
  }

  return serializeTransaction(record);
}

export async function updateTransaction(
  userId,
  transactionId,
  patch,
  { prisma, businessTimezone = DEFAULT_BUSINESS_TIMEZONE }
) {
  const updated = await runWithSerializationRetry(() =>
    prisma.$transaction(
      async (txClient) => {
        const existing = await txClient.transaction.findFirst({
          where: { id: transactionId, userId }
        });

        if (!existing) {
          throw new TransactionError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
        }

        const mergedType = patch.type !== undefined ? patch.type : existing.type;
        const mergedCategory = patch.category !== undefined ? patch.category : existing.category;
        const mergedDateStr =
          patch.date !== undefined ? patch.date : formatDateOnly(existing.date);

        const allowedCategories = CATEGORIES_BY_TYPE[mergedType] || [];
        if (!allowedCategories.includes(mergedCategory)) {
          throw new TransactionError(
            400,
            "VALIDATION_ERROR",
            `Category "${mergedCategory}" is not valid for ${mergedType} transactions.`
          );
        }

        if (isFutureBusinessDate(mergedDateStr, businessTimezone)) {
          throw new TransactionError(
            400,
            "VALIDATION_ERROR",
            "Future transaction dates are not allowed."
          );
        }

        const updateData = {};
        if (patch.type !== undefined) updateData.type = patch.type;
        if (patch.title !== undefined) updateData.title = patch.title;
        if (patch.amountPaise !== undefined) updateData.amountPaise = patch.amountPaise;
        if (patch.category !== undefined) updateData.category = patch.category;
        if (patch.date !== undefined) updateData.date = parseDateOnlyToUtcMidnight(patch.date);
        if ("paymentMethod" in patch) updateData.paymentMethod = patch.paymentMethod;
        if ("notes" in patch) updateData.notes = patch.notes;

        const result = await txClient.transaction.updateMany({
          where: { id: transactionId, userId },
          data: updateData
        });

        if (result.count === 0) {
          throw new TransactionError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
        }

        return txClient.transaction.findFirst({
          where: { id: transactionId, userId }
        });
      },
      { isolationLevel: "RepeatableRead" }
    )
  );

  return serializeTransaction(updated);
}

export async function deleteTransaction(userId, transactionId, { prisma }) {
  const result = await prisma.transaction.deleteMany({
    where: { id: transactionId, userId }
  });

  if (result.count === 0) {
    throw new TransactionError(404, "TRANSACTION_NOT_FOUND", "Transaction not found.");
  }
}
