import { describe, expect, it, vi } from 'vitest';
import type { HandlerResponse } from '#modules/gebeya-core/application/handler-response.js';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import { paymentCallbackRoute } from './payment-callback.route.js';

/** One order payment waiting for its result, and the callback naming it. */
async function callbackFor(method: string) {
  const payment = {
    id: 'a1',
    transactionId: 'refabc123xyz',
    method,
    status: 'AWAITING_PIN',
    orderId: 'o1',
    borrowerId: '251911223344',
    merchantId: 'm1',
    amount: 250,
  };
  type Where = { method?: string; OR: Array<{ transactionId: string } | undefined> };
  const prisma = {
    pendingPayment: { findFirst: () => Promise.resolve(null) },
    directPendingPayment: {
      findFirst: ({ where }: { where: Where }) =>
        Promise.resolve(
          (!where.method || where.method === payment.method) &&
            where.OR.some((ref) => ref?.transactionId === payment.transactionId)
            ? { ...payment }
            : null,
        ),
      update: ({ data }: { data: object }) => Promise.resolve(Object.assign(payment, data)),
    },
    paymentTransaction: {
      findFirst: () => Promise.resolve(null),
      create: () => Promise.resolve({}),
      updateMany: () => Promise.resolve({ count: 0 }),
    },
    order: { findUnique: () => Promise.resolve({ id: 'o1', status: 'DELIVERED' }) },
  };
  const deps = fakeScriptDeps({ prisma: prisma as never, createAuditLog: vi.fn() });
  const response = (await paymentCallbackRoute(deps).POST({
    json: () => Promise.resolve({ transactionId: 'refabc123xyz', paidAmount: 250 }),
    headers: new Headers(),
  } as never)) as unknown as HandlerResponse;
  return { response, payment };
}

describe('POST /api/payment-callback', () => {
  it('settles a payment of the super app', async () => {
    const { response, payment } = await callbackFor('GATEWAY');
    expect(response.status).toBe(200);
    expect(payment.status).toBe('COMPLETED');
  });

  // Anyone can call it. NIB pays the merchant for a YagoutPay payment, so only
  // YagoutPay's own answer may complete one.
  it.each(['YAGOUT_CHECKOUT', 'USSD_PUSH'])('leaves a %s payment as it is', async (method) => {
    const { response, payment } = await callbackFor(method);
    expect(response.body).toMatchObject({ message: expect.stringContaining('not found') });
    expect(payment.status).toBe('AWAITING_PIN');
  });
});
