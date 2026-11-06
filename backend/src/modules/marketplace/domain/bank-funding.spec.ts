import { describe, expect, it } from 'vitest';
import { bankPaysOf, bankPaysTotals, type FundingSettlement } from './bank-funding.js';

const points = (id: string, amount: number) => ({
  id,
  scope: 'BANK',
  type: 'LOYALTY_POINTS',
  discountRuleId: 'LOYALTY_POINTS',
  amount,
});
const bankRule = (id: string, amount: number) => ({
  id,
  scope: 'BANK',
  type: 'PERCENTAGE',
  discountRuleId: 'rule1',
  amount,
});
const shopRule = (id: string, amount: number) => ({
  id,
  scope: 'MERCHANT',
  type: 'FIXED',
  discountRuleId: 'rule2',
  amount,
});

const settlement = (status: FundingSettlement['status']): FundingSettlement => ({
  reference: 'DS-261106-7F3K9Q',
  status,
  paidOn: status === 'PAID' ? '2026-11-06' : null,
  paymentReference: status === 'PAID' ? 'FT26310ABC' : null,
});
const none = new Map<string, FundingSettlement>();

describe('what the bank pays for an order', () => {
  it('is nothing when the bank funds nothing on it', () => {
    expect(bankPaysOf('DELIVERED', [shopRule('d1', 50)], none)).toBeNull();
    expect(bankPaysOf('DELIVERED', [], none)).toBeNull();
  });

  it('adds the bank’s discounts and the points, apart from the shop’s own', () => {
    const pays = bankPaysOf(
      'DELIVERED',
      [points('d1', 0.1), bankRule('d2', 0.2), shopRule('d3', 5)],
      none,
    );
    expect(pays).toMatchObject({ amount: 0.3, points: 0.1 });
  });

  it.each([
    ['PENDING_MERCHANT_CONFIRMATION', null, 'PENDING_DELIVERY'],
    ['ON_DELIVERY', null, 'PENDING_DELIVERY'],
    ['DELIVERED', null, 'DUE'],
    ['DELIVERED', 'PENDING_APPROVAL', 'PENDING_APPROVAL'],
    ['DELIVERED', 'APPROVED', 'APPROVED'],
    ['DELIVERED', 'PAID', 'PAID'],
    ['CANCELLED', null, 'CANCELLED'],
  ] as const)('an order %s in settlement %s: %s', (orderStatus, status, state) => {
    const settlements = status ? new Map([['d1', settlement(status)]]) : none;
    const pays = bankPaysOf(orderStatus, [points('d1', 1)], settlements);
    expect(pays?.state).toBe(state);
    expect(pays?.settlement?.status ?? null).toBe(status);
    expect(pays?.attention).toBe(false);
  });

  it('names the settlement and the bank’s reference once paid', () => {
    const pays = bankPaysOf('DELIVERED', [points('d1', 1)], new Map([['d1', settlement('PAID')]]));
    expect(pays?.settlement).toEqual({
      reference: 'DS-261106-7F3K9Q',
      status: 'PAID',
      paidOn: '2026-11-06',
      paymentReference: 'FT26310ABC',
    });
  });

  it('flags a settled discount whose order is no longer delivered', () => {
    const pays = bankPaysOf('CANCELLED', [points('d1', 1)], new Map([['d1', settlement('PAID')]]));
    expect(pays).toMatchObject({ state: 'PAID', attention: true });
  });

  it('shows what is still to happen when an order’s discounts differ', () => {
    const pays = bankPaysOf(
      'DELIVERED',
      [points('d1', 1), bankRule('d2', 2)],
      new Map([['d1', settlement('PAID')]]),
    );
    expect(pays).toMatchObject({ amount: 3, state: 'DUE', settlement: null });
  });
});

describe('what the bank pays a merchant in all', () => {
  it('splits it into paid, still to come and after delivery', () => {
    const totals = bankPaysTotals(
      [
        { status: 'DELIVERED', discounts: [points('a', 10), shopRule('x', 99)] },
        { status: 'DELIVERED', discounts: [bankRule('b', 2.5)] },
        { status: 'DELIVERED', discounts: [points('c', 0.1), points('c2', 0.2)] },
        { status: 'DELIVERED', discounts: [points('d', 7)] },
        { status: 'ON_DELIVERY', discounts: [points('e', 4)] },
        { status: 'CANCELLED', discounts: [points('f', 100)] },
      ],
      new Map([
        ['b', settlement('APPROVED')],
        ['c', settlement('PENDING_APPROVAL')],
        ['c2', settlement('PENDING_APPROVAL')],
        ['d', settlement('PAID')],
      ]),
    );
    expect(totals).toEqual({ toCome: 12.8, paid: 7, afterDelivery: 4 });
  });
});
