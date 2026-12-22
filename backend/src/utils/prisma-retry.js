/**
 * Retry a Prisma transaction callback when PostgreSQL raises a serialization
 * or write-conflict error (Prisma P2034). Uses a tiny jittered delay between
 * attempts so concurrent updates re-read a fresh snapshot and re-validate.
 */
export async function runWithSerializationRetry(operation, maxAttempts = 3) {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (error?.code === "P2034" && attempt < maxAttempts) {
        const delayMs = 5 + Math.floor(Math.random() * 15);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      throw error;
    }
  }
}
