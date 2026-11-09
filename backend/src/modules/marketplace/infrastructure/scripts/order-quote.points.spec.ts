import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import {
  CheckoutPointsRefused,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';
import type { PricedOrder } from './order-pricing.script.js';

const line = (itemId: string, total: number) => ({
  itemId,
  variantId: null,
  quantity: 1,
  unitPrice: total,
  lineTotal: total,
  discountAmount: 0,
  discounts: [],
  optionSelections: [],
  item: { trackInventory: false, merchantId: 'm1', currency: 'ETB' },
});

vi.mock(
  '#modules/marketplace/infrastructure/scripts/order-pricing.script.js',
  async (importOriginal) => {
    const real = await importOriginal<typeof import('./order-pricing.script.js')>();
    return {
      ...real,
      orderPricingScript: () => ({
        priceOrderItems: async () =>
          ({
            lines: [line('i1', 1500), line('i2', 500)],
            totalAmount: 2000,
            requiresConfirmation: false,
          }) as unknown as PricedOrder,
      }),
    };
  },
);

const { orderQuoteRoute } = await import('./order-quote.route.js');

const LIMITS = {
  enabled: true,
  availablePoints: 8000,
  minPoints: 100,
  maxPoints: 8000,
  maxDiscountCents: 80_000,
  ratePoints: 10,
  rateBirrCents: 100,
  rateText: '10 points = 1 ETB',
};

function pointsStub() {
  return {
    limits: vi.fn(async () => LIMITS),
    plan: vi.fn(async (o: { points: number }) => ({
      points: o.points,
      discountCents: o.points * 10,
    })),
  };
}

let points: ReturnType<typeof pointsStub>;

function quote(body: Record<string, unknown>, session = true) {
  const route = orderQuoteRoute(
    fakeScriptDeps({
      prisma: { loanProduct: { findUnique: async () => ({ minLoan: 1000 }) } } as never,
      ...(session
        ? {}
        : { requireMiniAppAuthContext: () => Promise.reject(new Error('no session')) }),
    }),
    { points: points as unknown as CheckoutPoints },
  );
  return route.POST({
    json: async () => ({ items: [{ itemId: 'i1', quantity: 1 }], ...body }),
  } as never);
}

beforeEach(() => {
  points = pointsStub();
});

describe('the basket quote and loyalty points', () => {
  it('prices as before and offers the customer’s points', async () => {
    const res = await quote({});
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      totalAmount: 2000,
      totalBeforePoints: 2000,
      pointsDiscount: 0,
      points: {
        enabled: true,
        available: 8000,
        maxPoints: 8000,
        maxDiscount: 800,
        rateText: '10 points = 1 ETB',
        applied: null,
        error: null,
      },
    });
    expect(points.plan).not.toHaveBeenCalled();
  });

  it('takes the chosen points off last, as the order will', async () => {
    const res = await quote({ paymentType: 'BNPL', productId: 'p1', redeemPoints: 5000 });
    expect(points.limits).toHaveBeenCalledWith({
      customerId: '251900000000',
      paymentType: 'BNPL',
      orderCents: 200_000,
      minFinancedCents: 100_000,
    });
    expect(res.body).toMatchObject({
      subtotal: 2000,
      discountAmount: 0,
      totalBeforePoints: 2000,
      pointsDiscount: 500,
      totalAmount: 1500,
      points: { applied: { points: 5000, discount: 500 }, error: null },
    });
    const lines = (
      res.body as { lines: Array<{ lineTotal: number; discounts: Array<{ type: string }> }> }
    ).lines;
    expect(lines.map((l) => l.lineTotal)).toEqual([1125, 375]);
    expect(lines[0]!.discounts).toEqual([
      expect.objectContaining({ type: 'LOYALTY_POINTS', scope: 'BANK', amount: 375 }),
    ]);
  });

  it('says why the points can’t be used, and keeps the price without them', async () => {
    points.plan.mockRejectedValueOnce(new CheckoutPointsRefused('You only have 8,000 points.'));
    const res = await quote({ redeemPoints: 9000 });
    expect(res.body).toMatchObject({
      totalAmount: 2000,
      pointsDiscount: 0,
      points: { applied: null, error: 'You only have 8,000 points.' },
    });
  });

  it('never fails the price because of points', async () => {
    points.limits.mockRejectedValueOnce(new Error('Invalid object name PointsWallet'));
    const res = await quote({ redeemPoints: 5000 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ totalAmount: 2000, points: null });
  });

  it('offers no points without a signed-in customer', async () => {
    const res = await quote({ redeemPoints: 5000 }, false);
    expect(res.body).toMatchObject({ totalAmount: 2000, points: null });
    expect(points.limits).not.toHaveBeenCalled();
  });
});
