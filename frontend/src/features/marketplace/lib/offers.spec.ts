import { describe, expect, test } from 'vitest';
import { conditionalOffers, offerText, type ItemOffer } from './offers';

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

describe('offers', () => {
  test('describes what an offer takes off and when', () => {
    expect(offerText(offer, money)).toBe('Buy 3 or more: 10% off');
    expect(
      offerText(
        { ...offer, type: 'FIXED_ORDER', value: 500, minQuantity: 1, minAmount: 5000 },
        money,
      ),
    ).toBe('Spend 5000.00 ETB or more: 500.00 ETB off the order');
    expect(offerText({ ...offer, type: 'FIXED', value: 50, maxDiscountAmount: 200 }, money)).toBe(
      'Buy 3 or more: 50.00 ETB off each (up to 200.00 ETB)',
    );
    expect(offerText({ ...offer, minQuantity: 1 }, money)).toBe('10% off');
  });

  test('lists only offers with a condition', () => {
    const always = { ...offer, id: 'o2', minQuantity: 1 };
    const spend = { ...offer, id: 'o3', minQuantity: 1, minAmount: 1000 };
    expect(conditionalOffers([offer, always, spend]).map((o) => o.id)).toEqual(['o1', 'o3']);
    expect(conditionalOffers(undefined)).toEqual([]);
  });
});
