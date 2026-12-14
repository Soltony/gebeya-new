import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import type { CheckoutPoints } from '#modules/marketplace/application/checkout-points.port.js';

// The loyalty points steps of the merchant / admin Orders screen.
const syncOrderStock = vi.fn(async () => []);
vi.mock('#modules/marketplace/infrastructure/scripts/stock.script.js', () => ({
  OutOfStockError: class extends Error {},
  stockScript: () => ({ syncOrderStock, notifyLowStockLater: () => undefined }),
}));
vi.mock('#modules/storefront/infrastructure/scripts/customer-notifications.script.js', () => ({
  customerNotificationsScript: () => ({ notifyOrderUpdate: async () => undefined }),
}));

const { merchantOrdersRoute } = await import('./merchant-orders.route.js');

type Row = Record<string, any>;

function fakeDb(order: Row, opts: { loyalty?: boolean; paid?: boolean } = {}) {
  const tx = {
    order: {
      update: vi.fn(async ({ data }: { data: Row }) => Object.assign(order, data)),
    },
  };
  const prisma = {
    order: { findUnique: vi.fn(async () => ({ ...order })) },
    orderItemDiscount: { count: vi.fn(async () => (opts.loyalty ? 1 : 0)) },
    directPendingPayment: { count: vi.fn(async () => (opts.paid ? 1 : 0)) },
    loanApplication: { update: vi.fn(async () => ({})) },
    $transaction: vi.fn(async (work: (t: typeof tx) => Promise<unknown>) => work(tx)),
  };
  return { prisma, order };
}

function pointsStub() {
  return {
    orderDelivered: vi.fn(async (_orderId: string) => undefined),
    orderCancelled: vi.fn(async (_orderId: string, _reason: string | null) => undefined),
  };
}

let points: ReturnType<typeof pointsStub>;

function put(db: ReturnType<typeof fakeDb>, body: Row) {
  const route = merchantOrdersRoute(
    fakeScriptDeps({
      prisma: db.prisma as never,
      getUserFromSession: async () =>
        ({ id: 'staff1', merchantId: null, permissions: { orders: { update: true } } }) as never,
    }),
    { points: points as unknown as CheckoutPoints },
  );
  return route.PUT({ json: async () => body } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  points = pointsStub();
});

describe('the Orders screen and loyalty points', () => {
  it('releases the points of an order it cancels', async () => {
    const db = fakeDb(
      { id: 'o1', status: 'ON_DELIVERY', paymentType: 'DIRECT' },
      { loyalty: true },
    );
    const res = await put(db, { id: 'o1', status: 'CANCELLED', cancelReason: 'Out of stock' });
    expect(res.status).toBe(200);
    expect(points.orderCancelled).toHaveBeenCalledWith('o1', 'Out of stock');
  });

  it('won’t reopen a cancelled order whose points were given back', async () => {
    const db = fakeDb({ id: 'o1', status: 'CANCELLED', paymentType: 'BNPL' }, { loyalty: true });
    const res = await put(db, { id: 'o1', status: 'ON_DELIVERY' });
    expect(res.status).toBe(400);
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('marks a direct order paid partly with points delivered only once it is paid', async () => {
    const unpaid = fakeDb(
      { id: 'o1', status: 'ON_DELIVERY', paymentType: 'DIRECT' },
      { loyalty: true },
    );
    expect((await put(unpaid, { id: 'o1', status: 'DELIVERED' })).status).toBe(400);
    expect(points.orderDelivered).not.toHaveBeenCalled();

    const paid = fakeDb(
      { id: 'o1', status: 'ON_DELIVERY', paymentType: 'DIRECT' },
      { loyalty: true, paid: true },
    );
    expect((await put(paid, { id: 'o1', status: 'DELIVERED' })).status).toBe(200);
    expect(points.orderDelivered).toHaveBeenCalledWith('o1');
  });

  it('refuses to deliver an order paid entirely with points (the customer’s code does)', async () => {
    const db = fakeDb(
      { id: 'o1', status: 'ON_DELIVERY', paymentType: 'POINTS' },
      { loyalty: true },
    );
    expect((await put(db, { id: 'o1', status: 'DELIVERED' })).status).toBe(400);
    expect(points.orderDelivered).not.toHaveBeenCalled();
  });

  it('refuses to deliver a pay-later order (the customer’s confirmation creates its loan)', async () => {
    const db = fakeDb({
      id: 'o1',
      status: 'ON_DELIVERY',
      paymentType: 'BNPL',
      loanApplicationId: 'la1',
    });
    const res = await put(db, { id: 'o1', status: 'DELIVERED' });
    expect(res.status).toBe(400);
    expect(db.prisma.$transaction).not.toHaveBeenCalled();
    expect(syncOrderStock).not.toHaveBeenCalled();
    expect(db.order.status).toBe('ON_DELIVERY');
  });

  it('still lets the shop confirm and cancel a pay-later order', async () => {
    const confirmed = fakeDb({
      id: 'o1',
      status: 'PENDING_MERCHANT_CONFIRMATION',
      paymentType: 'BNPL',
      loanApplicationId: 'la1',
    });
    expect((await put(confirmed, { id: 'o1', status: 'ON_DELIVERY' })).status).toBe(200);
    const cancelled = fakeDb({
      id: 'o2',
      status: 'ON_DELIVERY',
      paymentType: 'BNPL',
      loanApplicationId: 'la2',
    });
    expect((await put(cancelled, { id: 'o2', status: 'CANCELLED' })).status).toBe(200);
    expect(cancelled.prisma.loanApplication.update).toHaveBeenCalled();
  });

  it('changes orders without points as before', async () => {
    const db = fakeDb({ id: 'o1', status: 'CANCELLED', paymentType: 'DIRECT' });
    expect((await put(db, { id: 'o1', status: 'ON_DELIVERY' })).status).toBe(200);
    const delivered = fakeDb({ id: 'o2', status: 'ON_DELIVERY', paymentType: 'DIRECT' });
    expect((await put(delivered, { id: 'o2', status: 'DELIVERED' })).status).toBe(200);
    expect(points.orderDelivered).not.toHaveBeenCalled();
    expect(points.orderCancelled).not.toHaveBeenCalled();
  });
});

describe('the Orders list: what the bank pays the merchant', () => {
  const pointsOff = {
    id: 'd1',
    name: 'Loyalty points',
    scope: 'BANK',
    type: 'LOYALTY_POINTS',
    discountRuleId: 'LOYALTY_POINTS',
    amount: 1,
  };
  const shopOff = {
    id: 'd2',
    name: 'Shop sale',
    scope: 'MERCHANT',
    type: 'FIXED',
    discountRuleId: 'r2',
    amount: 3,
  };
  const orderRow = (id: string, status: string, discounts: Row[]) => ({
    id,
    status,
    totalAmount: 0,
    paymentType: 'POINTS',
    prepaid: false,
    directPendingPayments: [],
    orderItems: [{ id: `${id}-line`, discounts }],
  });

  function list(lines: () => Promise<Row[]>) {
    const findMany = vi.fn(lines);
    const prisma = {
      order: {
        count: vi.fn(async () => 2),
        findMany: vi.fn(async () => [
          orderRow('o1', 'DELIVERED', [pointsOff]),
          orderRow('o2', 'DELIVERED', [shopOff]),
        ]),
      },
      discountSettlementLine: { findMany },
    };
    const route = merchantOrdersRoute(
      fakeScriptDeps({
        prisma: prisma as never,
        getUserFromSession: async () =>
          ({ id: 'm1', merchantId: 'shop1', permissions: { orders: { read: true } } }) as never,
      }),
    );
    return { findMany, get: () => route.GET({ url: 'http://x/api/merchants/orders' } as never) };
  }

  it('says where the bank’s payment stands, from Discount Settlements', async () => {
    const { findMany, get } = list(async () => [
      {
        orderItemDiscountId: 'd1',
        settlement: {
          reference: 'DS-1',
          status: 'PAID',
          paidOn: '2026-11-06',
          paymentReference: 'FT1',
        },
      },
    ]);
    const body = (await get()).body as Row;
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { orderId: { in: ['o1', 'o2'] }, live: true } }),
    );
    expect(body.data[0].bankPays).toEqual({
      amount: 1,
      points: 1,
      state: 'PAID',
      settlement: {
        reference: 'DS-1',
        status: 'PAID',
        paidOn: '2026-11-06',
        paymentReference: 'FT1',
      },
      attention: false,
    });
    expect(body.viewer).toBe('MERCHANT');
    // The shop's own discount: nothing from the bank.
    expect(body.data[1].bankPays).toBeNull();
    // Payments show as one field, not as the attempt rows.
    expect(body.data[0].paidOnline).toBeNull();
    expect(body.data[0]).not.toHaveProperty('directPendingPayments');
  });

  it('a delivered order in no settlement yet is due', async () => {
    const body = (await list(async () => []).get()).body as Row;
    expect(body.data[0].bankPays).toMatchObject({ amount: 1, state: 'DUE', settlement: null });
  });

  it('still lists the orders when the settlements can’t be read', async () => {
    const res = await list(async () => {
      throw new Error('timeout');
    }).get();
    expect(res.status).toBe(200);
    const body = res.body as Row;
    expect(body.data).toHaveLength(2);
    expect(body.data[0]).not.toHaveProperty('bankPays');
  });
});
