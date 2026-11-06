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

  it('changes orders without points as before', async () => {
    const db = fakeDb({ id: 'o1', status: 'CANCELLED', paymentType: 'DIRECT' });
    expect((await put(db, { id: 'o1', status: 'ON_DELIVERY' })).status).toBe(200);
    const delivered = fakeDb({ id: 'o2', status: 'ON_DELIVERY', paymentType: 'DIRECT' });
    expect((await put(delivered, { id: 'o2', status: 'DELIVERED' })).status).toBe(200);
    expect(points.orderDelivered).not.toHaveBeenCalled();
    expect(points.orderCancelled).not.toHaveBeenCalled();
  });
});
