import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '#generated/prisma/client.js';
import { ORDER_TRANSACTION_TIMEOUT_MS, orderTransaction } from './order-transaction.js';

const deadlock = () =>
  new Prisma.PrismaClientKnownRequestError('deadlock', { code: 'P2034', clientVersion: 'test' });

/** A client whose transactions fail with the given errors first, then run the work. */
function fakePrisma(failures: Error[]) {
  const queue = [...failures];
  return {
    $transaction: vi.fn((work: (tx: unknown) => Promise<unknown>, _options: unknown) => {
      const failure = queue.shift();
      return failure ? Promise.reject(failure) : work('tx');
    }),
  };
}

const placed = () => Promise.resolve('placed');

describe('placing an order in one transaction', () => {
  it('gives the transaction time to outlast SQL Server’s deadlock check', async () => {
    const prisma = fakePrisma([]);

    await expect(orderTransaction(prisma as never, (tx) => Promise.resolve(tx))).resolves.toBe(
      'tx',
    );

    expect(ORDER_TRANSACTION_TIMEOUT_MS).toBeGreaterThan(5_000);
    expect(prisma.$transaction).toHaveBeenCalledWith(expect.any(Function), {
      timeout: ORDER_TRANSACTION_TIMEOUT_MS,
    });
  });

  it('places the order again when SQL Server picks it as a deadlock victim', async () => {
    const prisma = fakePrisma([deadlock(), deadlock()]);

    await expect(orderTransaction(prisma as never, placed)).resolves.toBe('placed');

    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it('gives up after three deadlocks in a row', async () => {
    const prisma = fakePrisma([deadlock(), deadlock(), deadlock()]);

    await expect(orderTransaction(prisma as never, placed)).rejects.toThrow('deadlock');
    expect(prisma.$transaction).toHaveBeenCalledTimes(3);
  });

  it('never runs it again for any other failure (a refusal, no stock, a unique key)', async () => {
    const refused = new Error('Not enough points');
    const prisma = fakePrisma([refused]);

    await expect(orderTransaction(prisma as never, placed)).rejects.toBe(refused);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
  });
});
