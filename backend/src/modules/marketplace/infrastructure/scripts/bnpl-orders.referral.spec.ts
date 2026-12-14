import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import {
  CheckoutReferralRefused,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';

// Only the referral wiring of placing an order is under test: pricing, stock
// and eligibility are stubbed.
vi.mock('#modules/marketplace/infrastructure/scripts/order-pricing.script.js', () => ({
  OrderPricingError: class extends Error {},
  orderPricingScript: () => ({
    priceOrderItems: async () => ({ lines: [], totalAmount: 1500, requiresConfirmation: false }),
    toOrderItemsCreate: () => [],
  }),
}));
vi.mock('#modules/marketplace/infrastructure/scripts/stock.script.js', () => ({
  OutOfStockError: class extends Error {},
  stockScript: () => ({
    checkOrderStock: async () => null,
    reserveOrderStock: async () => [],
    releaseOrderStock: async () => undefined,
    commitOrderStock: async () => undefined,
    notifyLowStockLater: () => undefined,
  }),
}));
vi.mock('#modules/loans/infrastructure/scripts/borrower-validation.script.js', () => ({
  borrowerValidationScript: () => ({
    validateBorrowerEligibility: async () => ({ isEligible: true }),
  }),
}));

const { bnplOrdersRoute } = await import('./bnpl-orders.route.js');

const BUYER = '251900000000';

function fakePrisma() {
  const orders: Array<Record<string, unknown>> = [];
  const loanApplications: Array<Record<string, unknown>> = [];
  const tx = {
    order: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const order = { id: `o${orders.length + 1}`, ...data };
        return order;
      }),
    },
  };
  const prisma = {
    borrower: { upsert: vi.fn(async () => ({})) },
    loanProduct: {
      findUnique: vi.fn(async () => ({ provider: { initialBalance: 1_000_000 } })),
    },
    loanApplication: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const app = { id: `la${loanApplications.length + 1}`, ...data };
        loanApplications.push(app);
        return app;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          Object.assign(
            loanApplications.find((a) => a.id === where.id)!,
            data,
          );
        },
      ),
    },
    // The placed order is read back once committed.
    order: {
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const order = orders.find((o) => o.id === where.id);
        if (!order) throw new Error('No Order found');
        return { ...order };
      }),
    },
    // A transaction commits only when its work succeeds, as Prisma's does.
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => {
      const result = (await work(tx)) as { order: Record<string, unknown> };
      orders.push(result.order);
      return result;
    }),
  };
  return { prisma, tx, orders, loanApplications };
}

function referralsStub() {
  return {
    check: vi.fn(async (_input: unknown) => ({ affiliateName: 'Ali M.' })),
    attach: vi.fn(async (_input: unknown, _db: unknown) => undefined),
  };
}

async function place(body: Record<string, unknown>, referrals: CheckoutReferrals) {
  const db = fakePrisma();
  const route = bnplOrdersRoute(fakeScriptDeps({ prisma: db.prisma as never }), { referrals });
  const res = await route.POST({
    json: async () => ({ borrowerId: BUYER, merchantId: 'm1', items: [{ itemId: 'i1' }], ...body }),
  } as never);
  return { res, ...db };
}

describe('placing an order with a referral code', () => {
  let referrals: ReturnType<typeof referralsStub>;
  beforeEach(() => {
    referrals = referralsStub();
  });

  it('places an order without a code exactly as before', async () => {
    const { res, orders } = await place({ paymentType: 'DIRECT' }, referrals);
    expect(res.status).toBe(201);
    expect(orders).toHaveLength(1);
    expect(referrals.check).not.toHaveBeenCalled();
    expect(referrals.attach).not.toHaveBeenCalled();
  });

  it('checks the code first, then records it in the order transaction', async () => {
    const { res, tx } = await place({ paymentType: 'DIRECT', referralCode: ' ali123 ' }, referrals);
    expect(res.status).toBe(201);
    expect(referrals.check).toHaveBeenCalledWith({
      buyerId: BUYER,
      code: 'ali123',
      paymentType: 'DIRECT',
    });
    expect(referrals.attach).toHaveBeenCalledWith(
      { buyerId: BUYER, code: 'ali123', paymentType: 'DIRECT', orderId: 'o1' },
      tx,
    );
  });

  it('refuses a code that can’t be used before anything is created', async () => {
    referrals.check.mockRejectedValueOnce(
      new CheckoutReferralRefused('You can’t use your own referral code.', 403),
    );
    const { res, orders, loanApplications } = await place(
      { paymentType: 'BNPL', productId: 'p1', loanAmount: 1500, referralCode: 'ALI123' },
      referrals,
    );
    expect(res.status).toBe(403);
    expect(res.body).toEqual({
      error: 'You can’t use your own referral code.',
      field: 'referralCode',
    });
    expect(orders).toHaveLength(0);
    expect(loanApplications).toHaveLength(0);
  });

  it('rolls the order back, and cancels its loan application, when the code fails at the last moment', async () => {
    referrals.attach.mockRejectedValueOnce(
      new CheckoutReferralRefused('This code is not valid. Please check it and try again.'),
    );
    const { res, orders, loanApplications } = await place(
      { paymentType: 'BNPL', productId: 'p1', loanAmount: 1500, referralCode: 'ALI123' },
      referrals,
    );
    expect(res.status).toBe(409);
    expect(orders).toHaveLength(0);
    expect(loanApplications).toEqual([expect.objectContaining({ status: 'CANCELLED' })]);
  });
});
