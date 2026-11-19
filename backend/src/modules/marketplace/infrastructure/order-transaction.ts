import type { Prisma, PrismaClient } from '#generated/prisma/client.js';
import { withDeadlockRetry } from '#core/infrastructure/prisma/deadlock-retry.js';

/**
 * How long an order's placement transaction may take. Prisma's default (5
 * seconds) is too short: when two orders placed at the same moment deadlock,
 * SQL Server takes up to about 5 seconds to notice, and the order that goes on
 * must not have run out of time by then.
 */
export const ORDER_TRANSACTION_TIMEOUT_MS = 20_000;

/**
 * Runs the transaction that places an order (the order and its lines, its
 * stock, its referral code and its loyalty points), on every channel. When SQL
 * Server picks it as the victim of a deadlock with another order placed at the
 * same moment, everything it did is rolled back and it runs again (up to twice
 * more): it then sees what the other order changed, e.g. points already
 * reserved or stock already taken, and is refused for that reason.
 */
export function orderTransaction<T>(
  prisma: PrismaClient,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return withDeadlockRetry(
    () => prisma.$transaction(work, { timeout: ORDER_TRANSACTION_TIMEOUT_MS }),
    false,
  );
}
