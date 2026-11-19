import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import {
  CheckoutPointsRefused,
  type CheckoutPoints,
} from '#modules/marketplace/application/checkout-points.port.js';
import type { PricedOrder } from './order-pricing.script.js';

// The loyalty points steps of placing, confirming and cancelling an order.
// Pricing returns a fixed basket (the real points step is applied to it);
// stock and eligibility are stubbed.
const stock = {
  checkOrderStock: vi.fn(async () => null),
  reserveOrderStock: vi.fn(async () => []),
  releaseOrderStock: vi.fn(async () => undefined),
  commitOrderStock: vi.fn(async () => undefined),
  notifyLowStockLater: vi.fn(() => undefined),
};
const eligibility = { validateBorrowerEligibility: vi.fn(async () => ({ isEligible: true })) };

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
/** A 2,000 ETB basket: lines of 1,500 and 500 ETB after merchant and bank discounts. */
const basket = () =>
  ({
    lines: [line('i1', 1500), line('i2', 500)],
    totalAmount: 2000,
    requiresConfirmation: false,
  }) as unknown as PricedOrder;

vi.mock(
  '#modules/marketplace/infrastructure/scripts/order-pricing.script.js',
  async (importOriginal) => {
    const real = await importOriginal<typeof import('./order-pricing.script.js')>();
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
vi.mock('#modules/loans/infrastructure/scripts/borrower-validation.script.js', () => ({
  borrowerValidationScript: () => eligibility,
}));

const { bnplOrdersRoute } = await import('./bnpl-orders.route.js');

const BUYER = '251900000000';
const REQUEST = 'checkout-0001';

type Row = Record<string, any>;

function fakeDb(
  seed: { orders?: Row[]; loyaltyOrders?: string[]; paidOrders?: string[]; otps?: Row[] } = {},
) {
  const orders: Row[] = [...(seed.orders ?? [])];
  const loanApplications: Row[] = [];
  const otps: Row[] = [...(seed.otps ?? [])];
  const loyalty = new Set(seed.loyaltyOrders ?? []);
  const paid = new Set(seed.paidOrders ?? []);
  const tx = {
    order: {
      create: vi.fn(async ({ data }: { data: Row }) => ({ id: `o${orders.length + 1}`, ...data })),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) =>
        Object.assign(
          orders.find((o) => o.id === where.id)!,
          data,
        ),
      ),
      updateMany: vi.fn(async ({ where, data }: { where: Row; data: Row }) => {
        const order = orders.find((o) => o.id === where.id && o.status === where.status);
        if (order) Object.assign(order, data);
        return { count: order ? 1 : 0 };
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
    loanProduct: {
      findUnique: vi.fn(async () => ({ minLoan: 1000, provider: { initialBalance: 1_000_000 } })),
    },
    loanApplication: {
      create: vi.fn(async ({ data }: { data: Row }) => {
        const app = { id: `la${loanApplications.length + 1}`, ...data };
        loanApplications.push(app);
        return app;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Row }) => {
        Object.assign(loanApplications.find((a) => a.id === where.id) ?? {}, data);
      }),
      findUnique: vi.fn(async () => null),
    },
    order: {
      // A copy, as Prisma reads it: later updates do not change it.
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const order = orders.find((o) => o.id === where.id);
        return order ? { ...order } : null;
      }),
      // The placed order, read back once committed.
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) => {
        const order = orders.find((o) => o.id === where.id);
        if (!order) throw new Error('No Order found');
        return { ...order };
      }),
    },
    orderItemDiscount: {
      count: vi.fn(async ({ where }: { where: { orderItem: { orderId: string } } }) =>
        loyalty.has(where.orderItem.orderId) ? 2 : 0,
      ),
    },
    directPendingPayment: {
      count: vi.fn(async ({ where }: { where: { orderId: string } }) =>
        paid.has(where.orderId) ? 1 : 0,
      ),
    },
    // A transaction commits only when its work succeeds, as Prisma's does.
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => {
      const before = JSON.stringify({ orders, otps });
      try {
        const result = (await work(tx)) as { order?: Row } | unknown;
        if (result && typeof result === 'object' && 'order' in result && result.order) {
          orders.push(result.order as Row);
        }
        return result;
      } catch (error) {
        const saved = JSON.parse(before) as { orders: Row[]; otps: Row[] };
        orders.splice(0, orders.length, ...saved.orders);
        otps.splice(0, otps.length, ...saved.otps);
        throw error;
      }
    }),
  };
  return { prisma, tx, orders, loanApplications, otps };
}

function pointsStub() {
  return {
    limits: vi.fn(),
    // 10 points = 1 ETB: each point takes 10 cents off.
    plan: vi.fn(async (o: { points: number }) => ({
      points: o.points,
      discountCents: o.points * 10,
    })),
    orderOfRequest: vi.fn(
      async (_customerId: string, _requestId: string): Promise<string | null> => null,
    ),
    reserve: vi.fn(async (_order: unknown, _db: unknown) => undefined),
    forOrder: vi.fn(async () => null),
    orderDelivered: vi.fn(async (_orderId: string) => undefined),
    orderCancelled: vi.fn(async (_orderId: string, _reason: string | null) => undefined),
  };
}

let points: ReturnType<typeof pointsStub>;
let db: ReturnType<typeof fakeDb>;

function route() {
  return bnplOrdersRoute(fakeScriptDeps({ prisma: db.prisma as never }), {
    points: points as unknown as CheckoutPoints,
  });
}
const place = (body: Row) =>
  route().POST({
    json: async () => ({ borrowerId: BUYER, merchantId: 'm1', items: [{ itemId: 'i1' }], ...body }),
  } as never);
const update = (body: Row) => route().PUT({ json: async () => body } as never);

beforeEach(() => {
  vi.clearAllMocks();
  points = pointsStub();
  db = fakeDb();
});

describe('placing an order with loyalty points', () => {
  it('places an order without points exactly as before', async () => {
    const res = await place({ paymentType: 'DIRECT' });
    expect(res.status).toBe(201);
    expect(db.orders[0]).toMatchObject({ totalAmount: 2000, paymentType: 'DIRECT' });
    expect(points.plan).not.toHaveBeenCalled();
    expect(points.reserve).not.toHaveBeenCalled();
    expect(db.prisma.orderItemDiscount.count).not.toHaveBeenCalled();
  });

  it('takes the points off last and reserves them in the order transaction', async () => {
    const res = await place({ paymentType: 'DIRECT', redeemPoints: 5000, requestId: REQUEST });
    expect(res.status).toBe(201);
    expect(points.plan).toHaveBeenCalledWith({
      customerId: BUYER,
      paymentType: 'DIRECT',
      orderCents: 200_000,
      minFinancedCents: null,
      points: 5000,
    });
    const order = db.orders[0]!;
    expect(order).toMatchObject({ totalAmount: 1500, paymentType: 'DIRECT' });
    // 500 ETB spread 3:1 over the lines, as bank-funded LOYALTY_POINTS discounts.
    expect(order.orderItems.create).toEqual([
      expect.objectContaining({
        lineTotal: 1125,
        discounts: [
          expect.objectContaining({
            ruleId: 'LOYALTY_POINTS',
            scope: 'BANK',
            type: 'LOYALTY_POINTS',
            value: 3750,
            amount: 375,
          }),
        ],
      }),
      expect.objectContaining({
        lineTotal: 375,
        discounts: [expect.objectContaining({ value: 1250, amount: 125 })],
      }),
    ]);
    expect(points.reserve).toHaveBeenCalledWith(
      {
        customerId: BUYER,
        paymentType: 'DIRECT',
        orderCents: 200_000,
        minFinancedCents: null,
        orderId: 'o1',
        requestId: REQUEST,
        plan: { points: 5000, discountCents: 50_000 },
        orderPaymentType: 'DIRECT',
      },
      db.tx,
    );
  });

  it('records an order paid entirely with points as POINTS, with nothing left to pay', async () => {
    const res = await place({ paymentType: 'DIRECT', redeemPoints: 20_000, requestId: REQUEST });
    expect(res.status).toBe(201);
    expect(db.orders[0]).toMatchObject({ totalAmount: 0, paymentType: 'POINTS' });
    expect(points.reserve.mock.calls[0]![0]).toMatchObject({ orderPaymentType: 'POINTS' });
  });

  it('finances what is left after points on BNPL, checked against the product’s minimum loan', async () => {
    const res = await place({
      paymentType: 'BNPL',
      productId: 'p1',
      loanAmount: 1500,
      redeemPoints: 5000,
      requestId: REQUEST,
    });
    expect(res.status).toBe(201);
    expect(points.plan.mock.calls[0]![0]).toMatchObject({
      paymentType: 'BNPL',
      minFinancedCents: 100_000,
    });
    expect(db.loanApplications[0]).toMatchObject({ loanAmount: 1500, status: 'PENDING_DELIVERY' });
    expect(db.orders[0]).toMatchObject({ totalAmount: 1500, paymentType: 'BNPL' });
  });

  it('refuses a BNPL amount that is not the total after points', async () => {
    const res = await place({
      paymentType: 'BNPL',
      productId: 'p1',
      loanAmount: 2000,
      redeemPoints: 5000,
      requestId: REQUEST,
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ totalAmount: 1500 });
    expect(db.loanApplications).toHaveLength(0);
  });

  it('refuses points that can’t be used before anything is created', async () => {
    points.plan.mockRejectedValueOnce(
      new CheckoutPointsRefused(
        'With these points the amount to finance would be 500.00 ETB, below this product’s minimum loan of 1000.00 ETB. Use fewer points or pay directly.',
      ),
    );
    const res = await place({
      paymentType: 'BNPL',
      productId: 'p1',
      loanAmount: 500,
      redeemPoints: 15_000,
      requestId: REQUEST,
    });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ field: 'redeemPoints' });
    expect(db.orders).toHaveLength(0);
    expect(db.loanApplications).toHaveLength(0);
  });

  it('rolls the order back and cancels its loan application when the points are gone at the last moment', async () => {
    points.reserve.mockRejectedValueOnce(
      new CheckoutPointsRefused('Your points changed. Please review your order and try again.'),
    );
    const res = await place({
      paymentType: 'BNPL',
      productId: 'p1',
      loanAmount: 1500,
      redeemPoints: 5000,
      requestId: REQUEST,
    });
    expect(res.status).toBe(409);
    expect(res.body).toEqual({
      error: 'Your points changed. Please review your order and try again.',
      field: 'redeemPoints',
    });
    expect(db.orders).toHaveLength(0);
    expect(db.loanApplications).toEqual([expect.objectContaining({ status: 'CANCELLED' })]);
  });

  it('answers a retried checkout with the order it placed, creating nothing', async () => {
    db = fakeDb({ orders: [{ id: 'o7', borrowerId: BUYER, totalAmount: 1500 }] });
    points.orderOfRequest.mockResolvedValueOnce('o7');
    const res = await place({
      paymentType: 'BNPL',
      productId: 'p1',
      loanAmount: 1500,
      redeemPoints: 5000,
      requestId: REQUEST,
    });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: 'o7' });
    expect(eligibility.validateBorrowerEligibility).not.toHaveBeenCalled();
    expect(db.loanApplications).toHaveLength(0);
    expect(db.orders).toHaveLength(1);
  });

  it('needs whole points and a request id', async () => {
    expect(
      (await place({ paymentType: 'DIRECT', redeemPoints: 10.5, requestId: REQUEST })).status,
    ).toBe(400);
    expect((await place({ paymentType: 'DIRECT', redeemPoints: 100 })).status).toBe(400);
    expect(db.orders).toHaveLength(0);
  });
});

describe('delivering and cancelling an order with loyalty points', () => {
  const pointsOrder = {
    id: 'o1',
    borrowerId: BUYER,
    paymentType: 'POINTS',
    status: 'ON_DELIVERY',
    totalAmount: 0,
  };
  const otp = { id: 'otp1', orderId: 'o1', code: '123456', verified: false };

  it('completes an order paid entirely with points with the delivery code, then spends the points', async () => {
    db = fakeDb({ orders: [{ ...pointsOrder }], loyaltyOrders: ['o1'], otps: [{ ...otp }] });
    const wrong = await update({ id: 'o1', status: 'DELIVERED', deliveryCode: '000000' });
    expect(wrong.status).toBe(400);
    expect(db.orders[0]!.status).toBe('ON_DELIVERY');

    const res = await update({ id: 'o1', status: 'DELIVERED', deliveryCode: ' 123456 ' });
    expect(res.status).toBe(200);
    expect(db.orders[0]!.status).toBe('DELIVERED');
    expect(db.otps[0]!.verified).toBe(true);
    expect(stock.commitOrderStock).toHaveBeenCalledWith(db.tx, 'o1');
    expect(points.orderDelivered).toHaveBeenCalledWith('o1');
  });

  it('needs the code for an order paid entirely with points', async () => {
    db = fakeDb({ orders: [{ ...pointsOrder }], loyaltyOrders: ['o1'], otps: [{ ...otp }] });
    const res = await update({ id: 'o1', status: 'DELIVERED' });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ field: 'deliveryCode' });
    expect(points.orderDelivered).not.toHaveBeenCalled();
  });

  it('can only cancel a points order without loyalty points (the retired program’s test data)', async () => {
    db = fakeDb({ orders: [{ ...pointsOrder }], otps: [{ ...otp }] });
    const res = await update({ id: 'o1', status: 'DELIVERED', deliveryCode: '123456' });
    expect(res.status).toBe(400);
    expect(db.orders[0]!.status).toBe('ON_DELIVERY');
    expect(points.orderDelivered).not.toHaveBeenCalled();
  });

  it('delivers a direct order paid partly with points only once it is paid', async () => {
    const order = {
      id: 'o1',
      borrowerId: BUYER,
      paymentType: 'DIRECT',
      status: 'ON_DELIVERY',
      totalAmount: 1500,
    };
    db = fakeDb({ orders: [{ ...order }], loyaltyOrders: ['o1'] });
    expect((await update({ id: 'o1', status: 'DELIVERED' })).status).toBe(400);
    expect(points.orderDelivered).not.toHaveBeenCalled();

    db = fakeDb({ orders: [{ ...order }], loyaltyOrders: ['o1'], paidOrders: ['o1'] });
    expect((await update({ id: 'o1', status: 'DELIVERED' })).status).toBe(200);
    expect(points.orderDelivered).toHaveBeenCalledWith('o1');
  });

  it('gives the points back when the customer cancels', async () => {
    db = fakeDb({ orders: [{ ...pointsOrder }], loyaltyOrders: ['o1'] });
    const res = await update({ id: 'o1', status: 'CANCELLED', cancelReason: 'Changed my mind' });
    expect(res.status).toBe(200);
    expect(points.orderCancelled).toHaveBeenCalledWith('o1', 'Changed my mind');
    expect(stock.releaseOrderStock).toHaveBeenCalledWith(db.tx, 'o1');
  });

  it('leaves orders without points to the flow they had', async () => {
    db = fakeDb({
      orders: [{ id: 'o1', borrowerId: BUYER, paymentType: 'DIRECT', status: 'ON_DELIVERY' }],
    });
    expect((await update({ id: 'o1', status: 'CANCELLED' })).status).toBe(200);
    expect(points.orderCancelled).not.toHaveBeenCalled();
    expect(points.orderDelivered).not.toHaveBeenCalled();
  });
});
