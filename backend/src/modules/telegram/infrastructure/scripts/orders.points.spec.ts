import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import {
  CheckoutPointsRefused,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';
import {
  CheckoutReferralRefused,
  type CheckoutReferrals,
} from '#modules/marketplace/application/checkout-referrals.port.js';
import type { PricedOrder } from '#modules/marketplace/infrastructure/scripts/order-pricing.script.js';

// Loyalty points and referral codes on web shop and Telegram orders (the shared
// channel script). Pricing returns a fixed basket; the real points step applies.
const stock = {
  checkOrderStock: vi.fn(async () => null),
  reserveOrderStock: vi.fn(async () => []),
  releaseOrderStock: vi.fn(async () => undefined),
  commitOrderStock: vi.fn(async () => undefined),
  notifyLowStockLater: vi.fn(() => undefined),
};

const item = {
  id: 'i1',
  name: 'Phone case',
  merchantId: 'm1',
  sellingOption: 'DIRECT_ONLY',
  currency: 'ETB',
  merchant: { id: 'm1', name: 'Shop', status: 'ACTIVE' },
  variants: [],
  optionGroups: [],
  trackInventory: false,
};
const line = (itemId: string, total: number) => ({
  itemId,
  variantId: null,
  quantity: 1,
  unitPrice: total,
  lineTotal: total,
  discountAmount: 0,
  discounts: [],
  optionSelections: [],
  item,
});
/** A 2,000 ETB basket: 1,500 and 500 ETB. */
const basket = () =>
  ({
    lines: [line('i1', 1500), line('i2', 500)],
    totalAmount: 2000,
    requiresConfirmation: false,
  }) as unknown as PricedOrder;

vi.mock(
  '#modules/marketplace/infrastructure/scripts/order-pricing.script.js',
  async (importOriginal) => {
    const real =
      await importOriginal<
        typeof import('#modules/marketplace/infrastructure/scripts/order-pricing.script.js')
      >();
    return {
      ...real,
      orderPricingScript: () => ({
        priceOrderItems: async () => basket(),
        toOrderItemsCreate: (order: PricedOrder) =>
          order.lines.map((l) => ({
            itemId: l.itemId,
            lineTotal: l.lineTotal,
            discounts: l.discounts,
          })),
      }),
    };
  },
);
vi.mock('#modules/marketplace/infrastructure/scripts/stock.script.js', () => ({
  OutOfStockError: class extends Error {},
  stockScript: () => stock,
}));

const { telegramOrdersScript, WEB_CHANNEL, TelegramOrderError } =
  await import('./orders.script.js');

const BUYER = '251922000002';
const CART = {
  items: [
    { itemId: 'i1', quantity: 1, optionSelections: [] },
    { itemId: 'i2', quantity: 1, optionSelections: [] },
  ],
};
type Row = Record<string, any>;

function fakeDb(seed: { orders?: Row[]; loyalty?: string[]; otps?: Row[] } = {}) {
  const orders: Row[] = [...(seed.orders ?? [])];
  const otps: Row[] = [...(seed.otps ?? [])];
  const loyalty = new Set(seed.loyalty ?? []);
  const tx = {
    order: {
      create: vi.fn(async ({ data }: { data: Row }) => ({ id: `o${orders.length + 1}`, ...data })),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const o = orders.find(
          (x) =>
            x.id === where.id &&
            (!where.status ||
              (typeof where.status === 'string'
                ? x.status === where.status
                : where.status.in.includes(x.status))),
        );
        if (o) Object.assign(o, data);
        return { count: o ? 1 : 0 };
      }),
    },
    deliveryOtp: {
      findFirst: vi.fn(
        async ({ where }: { where: Row }) =>
          otps.find((o) => o.orderId === where.orderId && o.code === where.code && !o.verified) ??
          null,
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const otp = otps.find((o) => o.id === where.id && !o.verified);
        if (otp) Object.assign(otp, data);
        return { count: otp ? 1 : 0 };
      }),
    },
  };
  const prisma = {
    borrower: { upsert: vi.fn(async () => ({})) },
    order: {
      findFirst: vi.fn(async ({ where }: { where: Row }) => {
        const o = orders.find((x) => x.id === where.id && x.borrowerId === where.borrowerId);
        return o
          ? {
              ...o,
              orderItems: o.orderItems ?? [],
              directPendingPayments: [],
              merchant: { accountNumber: '1', name: 'Shop' },
            }
          : null;
      }),
    },
    orderItemDiscount: {
      count: vi.fn(async ({ where }: { where: { orderItem: { orderId: string } } }) =>
        loyalty.has(where.orderItem.orderId) ? 2 : 0,
      ),
    },
    directPendingPayment: { findFirst: vi.fn(async () => null) },
    deliveryOtp: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async ({ data }: { data: Row }) => {
        otps.push({ id: `otp${otps.length + 1}`, verified: false, ...data });
        return data;
      }),
    },
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => {
      const before = JSON.stringify(orders);
      try {
        const result = (await work(tx)) as { order?: Row } | unknown;
        if (result && typeof result === 'object' && 'order' in result && result.order)
          orders.push(result.order as Row);
        return result;
      } catch (error) {
        orders.splice(0, orders.length, ...(JSON.parse(before) as Row[]));
        throw error;
      }
    }),
  };
  return { prisma, tx, orders, otps };
}

function stubs() {
  return {
    points: {
      limits: vi.fn(async () => ({
        enabled: true,
        availablePoints: 8000,
        minPoints: 100,
        maxPoints: 8000,
        maxDiscountCents: 80_000,
        ratePoints: 10,
        rateBirrCents: 100,
        rateText: '10 points = 1 ETB',
      })),
      plan: vi.fn(async (o: { points: number }) => ({
        points: o.points,
        discountCents: o.points * 10,
      })),
      orderOfRequest: vi.fn(async (): Promise<string | null> => null),
      reserve: vi.fn(async (_o: unknown, _db: unknown) => undefined),
      forOrder: vi.fn(async () => null),
      orderDelivered: vi.fn(async (_id: string) => undefined),
      orderCancelled: vi.fn(async (_id: string, _r: string | null) => undefined),
    },
    referrals: {
      check: vi.fn(async () => ({ affiliateName: 'Ali M.' })),
      attach: vi.fn(async (_i: unknown, _db: unknown) => undefined),
    },
  };
}

let db: ReturnType<typeof fakeDb>;
let s: ReturnType<typeof stubs>;
const script = () =>
  telegramOrdersScript(
    fakeScriptDeps({ prisma: db.prisma as never, isSmsBypassEnabled: () => true }),
    WEB_CHANNEL,
    {
      points: s.points as unknown as CheckoutPoints,
      referrals: s.referrals as unknown as CheckoutReferrals,
    },
  );

beforeEach(() => {
  vi.clearAllMocks();
  db = fakeDb();
  s = stubs();
});

describe('web shop and Telegram orders with loyalty points and a referral code', () => {
  it('places an order without either exactly as before', async () => {
    const order = await script().createTelegramOrder({ borrowerId: BUYER }, CART);
    expect(order).toMatchObject({ totalAmount: 2000, paymentType: 'DIRECT' });
    expect(s.points.plan).not.toHaveBeenCalled();
    expect(s.referrals.check).not.toHaveBeenCalled();
  });

  it('takes the points off last and records them and the code with the order', async () => {
    const order = await script().createTelegramOrder({ borrowerId: BUYER }, CART, {
      redeemPoints: 5000,
      requestId: 'checkout-0001',
      referralCode: 'ali123',
    });
    expect(order).toMatchObject({ totalAmount: 1500, paymentType: 'DIRECT', channel: 'WEB' });
    expect(s.referrals.check).toHaveBeenCalledWith({
      buyerId: BUYER,
      code: 'ali123',
      paymentType: 'DIRECT',
    });
    expect(s.referrals.attach).toHaveBeenCalledWith(
      { buyerId: BUYER, code: 'ali123', paymentType: 'DIRECT', orderId: 'o1' },
      db.tx,
    );
    expect(s.points.reserve).toHaveBeenCalledWith(
      expect.objectContaining({
        customerId: BUYER,
        orderCents: 200_000,
        orderId: 'o1',
        requestId: 'checkout-0001',
        plan: { points: 5000, discountCents: 50_000 },
        orderPaymentType: 'DIRECT',
      }),
      db.tx,
    );
    expect(db.tx.order.create.mock.calls[0]![0].data.orderItems.create[0].discounts).toEqual([
      expect.objectContaining({ type: 'LOYALTY_POINTS', scope: 'BANK', value: 3750, amount: 375 }),
    ]);
  });

  it('records an order paid entirely with points as POINTS', async () => {
    const order = await script().createTelegramOrder({ borrowerId: BUYER }, CART, {
      redeemPoints: 20_000,
      requestId: 'checkout-0001',
    });
    expect(order).toMatchObject({ totalAmount: 0, paymentType: 'POINTS' });
  });

  it('answers a retried checkout with the order it placed', async () => {
    db = fakeDb({
      orders: [
        {
          id: 'o9',
          borrowerId: BUYER,
          status: 'ON_DELIVERY',
          totalAmount: 1500,
          paymentType: 'DIRECT',
        },
      ],
    });
    s.points.orderOfRequest.mockResolvedValueOnce('o9');
    const order = await script().createTelegramOrder({ borrowerId: BUYER }, CART, {
      redeemPoints: 5000,
      requestId: 'checkout-0001',
    });
    expect(order).toMatchObject({ id: 'o9' });
    expect(db.tx.order.create).not.toHaveBeenCalled();
  });

  it('refuses points or a code that can’t be used, keeping nothing', async () => {
    s.points.plan.mockRejectedValueOnce(new CheckoutPointsRefused('You only have 8,000 points.'));
    await expect(
      script().createTelegramOrder({ borrowerId: BUYER }, CART, {
        redeemPoints: 9000,
        requestId: 'checkout-0001',
      }),
    ).rejects.toMatchObject({ status: 409, message: 'You only have 8,000 points.' });
    s.referrals.check.mockRejectedValueOnce(
      new CheckoutReferralRefused('You can’t use your own referral code.', 403),
    );
    await expect(
      script().createTelegramOrder({ borrowerId: BUYER }, CART, { referralCode: 'MINE1' }),
    ).rejects.toBeInstanceOf(TelegramOrderError);
    s.points.reserve.mockRejectedValueOnce(
      new CheckoutPointsRefused('Your points changed. Please review your order and try again.'),
    );
    await expect(
      script().createTelegramOrder({ borrowerId: BUYER }, CART, {
        redeemPoints: 5000,
        requestId: 'checkout-0002',
      }),
    ).rejects.toMatchObject({ status: 409 });
    expect(db.orders).toHaveLength(0);
  });

  it('quotes the customer’s points and the price with them; never fails the price because of points', async () => {
    const quote = await script().quoteTelegramOrder(CART, {
      customerId: BUYER,
      redeemPoints: 5000,
    });
    expect(quote).toMatchObject({
      totalBeforePoints: 2000,
      pointsDiscount: 500,
      totalAmount: 1500,
      points: { available: 8000, applied: { points: 5000, discount: 500 }, error: null },
    });
    s.points.limits.mockRejectedValueOnce(new Error('Invalid object name PointsWallet'));
    expect(
      await script().quoteTelegramOrder(CART, { customerId: BUYER, redeemPoints: 5000 }),
    ).toMatchObject({
      totalAmount: 2000,
      points: null,
    });
    expect((await script().quoteTelegramOrder(CART)).points).toBeNull();
  });

  it('gives the points back when the customer cancels', async () => {
    db = fakeDb({
      orders: [{ id: 'o1', borrowerId: BUYER, status: 'ON_DELIVERY', channel: 'WEB' }],
      loyalty: ['o1'],
    });
    await script().cancelTelegramOrder({ borrowerId: BUYER }, 'o1', 'Changed my mind');
    expect(s.points.orderCancelled).toHaveBeenCalledWith('o1', 'Changed my mind');
    expect(stock.releaseOrderStock).toHaveBeenCalled();
  });

  it('confirms an order paid entirely with points with its delivery code, then spends the points', async () => {
    db = fakeDb({
      orders: [
        {
          id: 'o1',
          borrowerId: BUYER,
          status: 'ON_DELIVERY',
          paymentType: 'POINTS',
          channel: 'WEB',
        },
      ],
      loyalty: ['o1'],
    });
    const sent = await script().sendDeliveryCode({ borrowerId: BUYER }, 'o1');
    expect(sent.devCode).toMatch(/^\d{6}$/);
    await expect(
      script().confirmDelivery({ borrowerId: BUYER }, 'o1', '000000'),
    ).rejects.toMatchObject({
      status: 400,
    });
    await script().confirmDelivery({ borrowerId: BUYER }, 'o1', sent.devCode!);
    expect(db.orders[0]!.status).toBe('DELIVERED');
    expect(stock.commitOrderStock).toHaveBeenCalledWith(db.tx, 'o1');
    expect(s.points.orderDelivered).toHaveBeenCalledWith('o1');
  });

  it('confirms other orders by their payment, not a code', async () => {
    db = fakeDb({
      orders: [
        {
          id: 'o1',
          borrowerId: BUYER,
          status: 'ON_DELIVERY',
          paymentType: 'DIRECT',
          channel: 'WEB',
        },
      ],
    });
    await expect(script().sendDeliveryCode({ borrowerId: BUYER }, 'o1')).rejects.toMatchObject({
      status: 400,
    });
  });
});
