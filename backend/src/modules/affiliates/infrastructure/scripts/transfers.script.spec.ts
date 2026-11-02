import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '#generated/prisma/client.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { AffiliateError } from './programs.script.js';
import { transfersScript } from './transfers.script.js';

const BORROWER = '251900000000';

const TRANSFER = {
  id: 't1',
  reference: 'AFT-261102-TEST',
  purpose: 'WITHDRAWAL',
  status: 'PENDING_REVIEW',
  phone: BORROWER,
  points: 100,
  amount: 10,
  creditAccount: '1234567890',
  createdAt: new Date(),
  completedAt: null,
};

const deadlock = () =>
  new Prisma.PrismaClientKnownRequestError('Transaction failed due to a deadlock.', {
    code: 'P2034',
    clientVersion: 'test',
  });

/** Just enough Prisma to reach a reservation's transaction; the test decides how it ends. */
function withdrawPoints(transaction: () => Promise<unknown>) {
  const $transaction = vi.fn(transaction);
  const prisma = {
    affiliate: { findFirst: () => Promise.resolve(null) },
    affiliatePointsSettingsVersion: { findFirst: () => Promise.resolve(null) },
    affiliateTransfer: { findUnique: () => Promise.resolve(null) },
    phoneAccount: { findFirst: () => Promise.resolve({ accountNumber: '1234567890' }) },
    $transaction,
  };
  const { requestPointsWithdrawal } = transfersScript(fakeScriptDeps({ prisma: prisma as never }));
  const result = requestPointsWithdrawal(BORROWER, { points: 100, requestId: 'request-0001' });
  return { $transaction, result };
}

describe('reserving points when SQL Server picks the transaction as a deadlock victim', () => {
  it('runs the reservation again, since the victim was rolled back entirely', async () => {
    const { $transaction, result } = withdrawPoints(
      vi
        .fn<() => Promise<unknown>>()
        .mockRejectedValueOnce(deadlock())
        .mockRejectedValueOnce(deadlock())
        .mockResolvedValueOnce(TRANSFER),
    );
    await expect(result).resolves.toMatchObject({ id: 't1', status: 'PENDING_REVIEW' });
    expect($transaction).toHaveBeenCalledTimes(3);
  });

  it('gives up politely when the deadlocks continue', async () => {
    const { $transaction, result } = withdrawPoints(() => Promise.reject(deadlock()));
    const error = await result.catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AffiliateError);
    expect(error).toMatchObject({
      status: 409,
      message: 'Your points are busy with another request. Please try again.',
    });
    expect($transaction).toHaveBeenCalledTimes(3);
  });

  it('does not run again for any other failure', async () => {
    const failure = new Error('Connection lost');
    const { $transaction, result } = withdrawPoints(() => Promise.reject(failure));
    await expect(result).rejects.toBe(failure);
    expect($transaction).toHaveBeenCalledTimes(1);
  });
});
