import { describe, expect, test } from 'vitest';
import { translator } from '@/testing/i18n';

const t = translator('marketplace.offers');
import {
  basketOf,
  conditionalOffers,
  offerApplied,
  offerLines,
  offerText,
  type ItemOffer,
} from './offers';

const money = (amount: number) => `${amount.toFixed(2)} ETB`;

const offer: ItemOffer = {
  id: 'o1',
  name: 'Buy more',
  scope: 'MERCHANT',
  type: 'PERCENTAGE',
  value: 10,
  minQuantity: 3,
  minAmount: null,
  maxDiscountAmount: null,
};

const tiered: ItemOffer = {
  ...offer,
  id: 't',
  value: 5,
  minQuantity: 2,
  tierBasis: 'QUANTITY',
  tiers: [
    { from: 2, to: 4, value: 5 },
    { from: 5, to: null, value: 10 },
  ],
};

describe('offers', () => {
  test('describes what an offer takes off and when', () => {
    expect(offerText(offer, money, t)).toBe('Buy 3 or more: 10% off');
    expect(
      offerText(
        { ...offer, type: 'FIXED_ORDER', value: 500, minQuantity: 1, minAmount: 5000 },
        money,
        t,
      ),
    ).toBe('Spend 5000.00 ETB or more: 500.00 ETB off the order');
    expect(
      offerText({ ...offer, type: 'FIXED', value: 50, maxDiscountAmount: 200 }, money, t),
    ).toBe('Buy 3 or more: 50.00 ETB off each (up to 200.00 ETB)');
    expect(offerText({ ...offer, minQuantity: 1 }, money, t)).toBe('10% off');
  });

  test('lists only offers with a condition', () => {
    const always = { ...offer, id: 'o2', minQuantity: 1 };
    const spend = { ...offer, id: 'o3', minQuantity: 1, minAmount: 1000 };
    expect(conditionalOffers([offer, always, spend]).map((o) => o.id)).toEqual(['o1', 'o3']);
    expect(conditionalOffers(undefined)).toEqual([]);
  });

  test('a tiered offer is one line per range', () => {
    const lines = offerLines([tiered]);
    expect(lines.map((l) => [l.id, l.ruleId, l.value])).toEqual([
      ['t#0', 't', 5],
      ['t#1', 't', 10],
    ]);
    expect(lines.map((l) => offerText(l, money, t))).toEqual([
      'Buy 2–4: 5% off',
      'Buy 5 or more: 10% off',
    ]);
    const byAmount = offerLines([
      {
        ...tiered,
        type: 'FIXED_ORDER',
        tierBasis: 'AMOUNT',
        tiers: [
          { from: 1000, to: 4999.99, value: 100 },
          { from: 5000, to: null, value: 400 },
        ],
      },
    ]);
    expect(byAmount.map((l) => offerText(l, money, t))).toEqual([
      'Spend 1000.00 ETB–4999.99 ETB: 100.00 ETB off the order',
      'Spend 5000.00 ETB or more: 400.00 ETB off the order',
    ]);
    // A first range from one unit still has a condition: its upper end.
    expect(
      conditionalOffers([{ ...tiered, tiers: [{ from: 1, to: 2, value: 5 }] }]).map((l) => l.id),
    ).toEqual(['t#0']);
  });

  test('marks the range the basket is in once the quote applies the discount', () => {
    const [low, high] = offerLines([tiered]);
    const applied = new Set(['t']);
    const basket = basketOf([{ quantity: 3, unitPrice: 100 }]);
    expect(basket).toEqual({ units: 3, amount: 300 });
    expect(offerApplied(low!, applied, basket)).toBe(true);
    expect(offerApplied(high!, applied, basket)).toBe(false);
    expect(offerApplied(low!, new Set(), basket)).toBe(false);
    const [plain] = offerLines([offer]);
    expect(offerApplied(plain!, new Set(['o1']), basket)).toBe(true);
  });
});
