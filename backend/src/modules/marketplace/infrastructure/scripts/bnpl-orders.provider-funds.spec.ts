import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';

// Only the provider-funds checks are under test: pricing, stock and
// eligibility are stubbed.
const stock = {
  checkOrderStock: vi.fn(async () => null),
  reserveOrderStock: vi.fn(async () => []),
  releaseOrderStock: vi.fn(async () => undefined),
  commitOrderStock: vi.fn(async () => undefined),
  notifyLowStockLater: vi.fn(() => undefined),
};
vi.mock('#modules/marketplace/infrastructure/scripts/order-pricing.script.js', () => ({
  OrderPricingError: class extends Error {},
  orderPricingScript: () => ({
    priceOrderItems: async () => ({ lines: [], totalAmount: 1500, requiresConfirmation: false }),
    toOrderItemsCreate: () => [],
  }),
}));
vi.mock('#modules/marketplace/infrastructure/scripts/stock.script.js', () => ({
  OutOfStockError: class extends Error {},
  stockScript: () => stock,
}));
vi.mock('#modules/loans/infrastructure/scripts/borrower-validation.script.js', () => ({
  borrowerValidationScript: () => ({
    validateBorrowerEligibility: async () => ({ isEligible: true }),
  }),
}));

const { bnplOrdersRoute } = await import('./bnpl-orders.route.js');

const BUYER = '251900000000';

function fakePrisma(providerBalance: number) {
  const orders: Array<Record<string, unknown>> = [
    {
      id: 'o1',
      borrowerId: BUYER,
      status: 'ON_DELIVERY',
      paymentType: 'BNPL',
      totalAmount: 1500,
      loanApplicationId: 'la1',
    },
  ];
  const loanApplications: Array<Record<string, unknown>> = [
    { id: 'la1', productId: 'p1', loanAmount: 1500, status: 'PENDING_DELIVERY' },
  ];
  const tx = {
    order: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `o${orders.length + 1}`,
        ...data,
      })),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) =>
        Object.assign(
          orders.find((o) => o.id === where.id)!,
          data,
        ),
      ),
    },
  };
  const prisma = {
    borrower: { upsert: vi.fn(async () => ({})) },
    loanProduct: {
      findUnique: vi.fn(async () => ({ provider: { initialBalance: providerBalance } })),
    },
    loanApplication: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const app = { id: `la${loanApplications.length + 1}`, ...data };
        loanApplications.push(app);
        return app;
      }),
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          loanApplications.find((a) => a.id === where.id) ?? null,
      ),
    },
    orderItemDiscount: { count: vi.fn(async () => 0) },
    order: {
      findUnique: vi.fn(
        async ({ where }: { where: { id: string } }) =>
          orders.find((o) => o.id === where.id) ?? null,
      ),
    },
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { prisma, tx, orders, loanApplications };
}

function route(providerBalance: number) {
  const db = fakePrisma(providerBalance);
  return { route: bnplOrdersRoute(fakeScriptDeps({ prisma: db.prisma as never })), ...db };
}

describe('a BNPL order whose provider has too little money', () => {
  it('is refused when it is placed, before a loan application exists', async () => {
    const { route: r, loanApplications, tx } = route(1000);
    const res = await r.POST({
      json: async () => ({
        borrowerId: BUYER,
        merchantId: 'm1',
        productId: 'p1',
        loanAmount: 1500,
        items: [{ itemId: 'i1' }],
      }),
    } as never);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'PROVIDER_FUNDS', field: 'productId' });
    expect(loanApplications).toHaveLength(1); // only the one already on o1
    expect(tx.order.create).not.toHaveBeenCalled();
  });

  it('can’t be confirmed delivered: the order stays on delivery and its stock on the shelf', async () => {
    const { route: r, orders, tx } = route(1000);
    const res = await r.PUT({ json: async () => ({ id: 'o1', status: 'DELIVERED' }) } as never);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'PROVIDER_FUNDS' });
    expect(orders[0]).toMatchObject({ status: 'ON_DELIVERY' });
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(stock.commitOrderStock).not.toHaveBeenCalled();
  });
});

describe('a BNPL order whose provider can fund it', () => {
  it('is placed', async () => {
    const { route: r, tx } = route(1500);
    const res = await r.POST({
      json: async () => ({
        borrowerId: BUYER,
        merchantId: 'm1',
        productId: 'p1',
        loanAmount: 1500,
        items: [{ itemId: 'i1' }],
      }),
    } as never);
    expect(tx.order.create).toHaveBeenCalled();
    expect(res.status).not.toBe(409);
  });
});
