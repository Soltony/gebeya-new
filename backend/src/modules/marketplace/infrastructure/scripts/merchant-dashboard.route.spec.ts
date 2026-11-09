import { describe, expect, it, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';

// The merchant dashboard's figures for what the bank pays (points and bank discounts).
vi.mock('#modules/marketplace/infrastructure/scripts/stock.script.js', () => ({
  stockScript: () => ({ listStockLevels: async () => [] }),
}));

const { merchantDashboardRoute } = await import('./merchant-dashboard.route.js');

type Row = Record<string, any>;

const discount = (id: string, amount: number, type = 'LOYALTY_POINTS') => ({
  id,
  scope: 'BANK',
  type,
  discountRuleId: type === 'LOYALTY_POINTS' ? 'LOYALTY_POINTS' : 'rule1',
  amount,
});

const order = (id: string, status: string, totalAmount: number, discounts: Row[]) => ({
  id,
  status,
  totalAmount,
  paymentType: 'DIRECT',
  createdAt: new Date(),
  orderItems: [
    {
      id: `${id}-l`,
      itemId: 'i1',
      item: { name: 'Bag' },
      quantity: 1,
      lineTotal: totalAmount,
      discounts,
    },
  ],
});

function dashboard(lines: () => Promise<Row[]>, user: Row = { id: 'u1', merchantId: 'shop1' }) {
  const findMany = vi.fn(lines);
  const prisma = {
    order: {
      findMany: vi.fn(async () => [
        order('o1', 'DELIVERED', 900, [discount('a', 100)]),
        order('o2', 'DELIVERED', 500, [discount('b', 20, 'PERCENTAGE')]),
        order('o3', 'ON_DELIVERY', 0, [discount('c', 40)]),
        order('o4', 'CANCELLED', 0, [discount('d', 70)]),
      ]),
    },
    item: { count: vi.fn(async () => 1) },
    discountSettlementLine: { findMany },
  };
  const route = merchantDashboardRoute(
    fakeScriptDeps({ prisma: prisma as never, getUserFromSession: async () => user as never }),
  );
  return { findMany, get: async () => (await route.GET()).body as Row };
}

describe('the merchant dashboard: what the bank pays', () => {
  it('splits it into still to come, paid and after delivery', async () => {
    const { findMany, get } = dashboard(async () => [
      {
        orderItemDiscountId: 'a',
        settlement: {
          reference: 'DS-1',
          status: 'PAID',
          paidOn: '2026-11-06',
          paymentReference: 'FT1',
        },
      },
    ]);
    const body = await get();
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { settlement: { merchantId: 'shop1' }, live: true } }),
    );
    expect(body.bankPays).toEqual({ toCome: 20, paid: 100, afterDelivery: 40 });
    // Points only, not the bank's discount rules.
    expect(body.loyaltyPoints).toEqual({
      totalDiscount: 100,
      todaysDiscount: 100,
      orderValueBeforePoints: 1500,
    });
  });

  it('leaves it out when the settlements can’t be read', async () => {
    const body = await dashboard(async () => {
      throw new Error('timeout');
    }).get();
    expect(body.bankPays).toBeNull();
    expect(body.totalRevenue).toBe(1400);
  });

  it('is zero for a user with no shop', async () => {
    const body = await dashboard(async () => [], { id: 'u1', merchantId: null }).get();
    expect(body.bankPays).toEqual({ toCome: 0, paid: 0, afterDelivery: 0 });
  });
});
