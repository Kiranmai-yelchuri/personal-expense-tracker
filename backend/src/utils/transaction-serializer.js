import { formatPaiseToRupees } from "./money.js";
import { formatDateOnly } from "./dates.js";

/**
 * Serialize a Prisma Transaction record into the public REST API JSON contract.
 * Never exposes userId or raw BigInt values.
 */
export function serializeTransaction(tx) {
  return {
    id: tx.id,
    type: tx.type,
    title: tx.title,
    amount: formatPaiseToRupees(tx.amountPaise),
    category: tx.category,
    date: formatDateOnly(tx.date),
    paymentMethod: tx.paymentMethod ?? null,
    notes: tx.notes ?? null,
    createdAt: tx.createdAt instanceof Date ? tx.createdAt.toISOString() : tx.createdAt,
    updatedAt: tx.updatedAt instanceof Date ? tx.updatedAt.toISOString() : tx.updatedAt
  };
}
