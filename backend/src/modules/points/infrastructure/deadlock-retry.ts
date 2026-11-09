import { Prisma } from '#generated/prisma/client.js';

export const prismaCode = (error: unknown): string | null =>
  error instanceof Prisma.PrismaClientKnownRequestError ? error.code : null;

/**
 * Runs `work`, again up to twice when SQL Server picks it as a deadlock
 * victim (P2034: everything it did was rolled back). Inside an outer
 * transaction (`nested`) the outer caller decides, so nothing is retried here.
 */
export async function withDeadlockRetry<T>(work: () => Promise<T>, nested: boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await work();
    } catch (error) {
      if (nested || prismaCode(error) !== 'P2034' || attempt >= 3) throw error;
    }
  }
}
