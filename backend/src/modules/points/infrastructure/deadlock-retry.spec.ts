import { describe, expect, it } from 'vitest';
import { Prisma } from '#generated/prisma/client.js';
import { withDeadlockRetry } from './deadlock-retry.js';

describe('deadlock retry', () => {
  const deadlock = () =>
    new Prisma.PrismaClientKnownRequestError('deadlock', { code: 'P2034', clientVersion: 'test' });

  it('runs a deadlock victim again, up to three times in all', async () => {
    let calls = 0;
    await expect(
      withDeadlockRetry(async () => (++calls < 3 ? Promise.reject(deadlock()) : 'ok'), false),
    ).resolves.toBe('ok');
    expect(calls).toBe(3);
  });

  it('leaves retrying to the outer transaction when nested', async () => {
    let calls = 0;
    await expect(
      withDeadlockRetry(async () => (calls++, Promise.reject(deadlock())), true),
    ).rejects.toThrow('deadlock');
    expect(calls).toBe(1);
  });
});
