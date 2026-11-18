import { describe, expect, it, vi } from 'vitest';
import type { HandlerResponse } from '#modules/gebeya-core/application/handler-response.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { pendingPaymentsResolveRoute } from './pending-payments-resolve.route.js';

/**
 * A pending payment `pp-1` on a loan with this repayment status; `FT-USED`
 * settles another payment and `FT-WAITING` is in another waiting request.
 */
function setup(repaymentStatus: string) {
  const create = vi.fn(() => Promise.resolve({ id: 'change-new' }));
  const prisma = {
    pendingPayment: {
      findUnique: vi.fn(({ where }: { where: { id?: string; transactionId?: string } }) => {
        if (where.id === 'pp-1')
          return Promise.resolve({
            id: 'pp-1',
            status: 'EXPIRED',
            transactionId: 'gateway-1',
            loanId: 'loan-1',
            borrowerId: '251911910069',
            amount: 6911.75,
            loan: { repaymentStatus, product: null },
          });
        if (where.transactionId === 'FT-USED') return Promise.resolve({ id: 'pp-other' });
        return Promise.resolve(null);
      }),
    },
    pendingChange: {
      findFirst: vi.fn(({ where }: { where: { entityId?: string; payload?: { contains: string } } }) =>
        Promise.resolve(
          where.payload?.contains === '"ftReference":"FT-WAITING"' ? { id: 'change-other' } : null,
        ),
      ),
      create,
    },
  };
  const deps = {
    prisma,
    createAuditLog: vi.fn(() => Promise.resolve()),
    getUserFromSession: () =>
      Promise.resolve({ id: 'maker-1', permissions: { 'pending-payments': { update: true } } }),
  } as unknown as ScriptDeps;
  const post = (ftReference: string) =>
    pendingPaymentsResolveRoute(deps).POST({
      json: () => Promise.resolve({ pendingPaymentId: 'pp-1', ftReference }),
      headers: new Headers(),
    } as never) as unknown as Promise<HandlerResponse>;
  return { post, create };
}

describe('POST /api/pending-payments/resolve', () => {
  it('refuses a payment on a loan that is already paid', async () => {
    const { post, create } = setup('Paid');
    const res = await post('FT23456789');
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: expect.stringContaining('already fully paid') });
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses an FT reference already used or already waiting for approval', async () => {
    const { post, create } = setup('Unpaid');
    for (const ft of ['FT-USED', 'FT-WAITING']) {
      const res = await post(ft);
      expect(res.status, ft).toBe(409);
      expect(res.body, ft).toMatchObject({ error: expect.stringContaining(ft) });
    }
    expect(create).not.toHaveBeenCalled();
  });

  it('queues a request for a loan that still owes', async () => {
    const { post, create } = setup('Unpaid');
    const res = await post('FT-NEW');
    expect(res.status).toBe(200);
    expect(create).toHaveBeenCalled();
  });
});
