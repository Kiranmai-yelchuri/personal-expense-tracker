import argon2 from "argon2";

export const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456, // 19 MiB
  timeCost: 2,
  parallelism: 1
});

const MAX_CONCURRENT_HASHES = 4;
let activeOperations = 0;
const waitQueue = [];
let dummyHashPromise = null;

async function withConcurrencyLimit(fn) {
  if (activeOperations >= MAX_CONCURRENT_HASHES) {
    await new Promise((resolve) => waitQueue.push(resolve));
  }
  activeOperations += 1;
  try {
    return await fn();
  } finally {
    activeOperations -= 1;
    const next = waitQueue.shift();
    if (next) {
      next();
    }
  }
}

export async function hashPassword(plainPassword) {
  return withConcurrencyLimit(() => argon2.hash(plainPassword, ARGON2_OPTIONS));
}

export async function verifyPassword(storedHash, plainPassword) {
  return withConcurrencyLimit(async () => {
    try {
      return await argon2.verify(storedHash, plainPassword);
    } catch {
      return false;
    }
  });
}

export function needsPasswordRehash(storedHash) {
  try {
    return argon2.needsRehash(storedHash, ARGON2_OPTIONS);
  } catch {
    return false;
  }
}

function getDummyPasswordHash() {
  if (!dummyHashPromise) {
    dummyHashPromise = hashPassword("Dummy_Timing_Safe_Password_#2026");
  }
  return dummyHashPromise;
}

/**
 * Perform an Argon2id verification against a precomputed dummy hash
 * to reduce timing differences when an email does not exist.
 */
export async function verifyWithDummyHash(plainPassword) {
  const dummyHash = await getDummyPasswordHash();
  await verifyPassword(dummyHash, plainPassword);
}
