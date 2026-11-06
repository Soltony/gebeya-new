import { describe, expect, it } from 'vitest';
import { isLoyaltyPointsDiscount, splitPointsDiscount } from './points-discount.js';

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe('the points discount spread over the order lines', () => {
  it('takes 500 ETB (5,000 points) off a 2,000 ETB order in proportion, exactly', () => {
    // Lines of 1,500 ETB and 500 ETB after merchant and bank discounts.
    const shares = splitPointsDiscount([150_000, 50_000], 50_000, 5000);
    expect(shares).toEqual([
      { cents: 37_500, points: 3750 },
      { cents: 12_500, points: 1250 },
    ]);
  });

  it('gives the odd cents and points to the largest remainders, so the lines add up', () => {
    const lines = [33_333, 33_333, 33_334];
    const shares = splitPointsDiscount(lines, 10_001, 1001);
    expect(sum(shares.map((s) => s.cents))).toBe(10_001);
    expect(sum(shares.map((s) => s.points))).toBe(1001);
    shares.forEach((s, i) => expect(s.cents).toBeLessThanOrEqual(lines[i]!));
  });

  it('takes everything off an order paid entirely with points, and nothing off a free line', () => {
    const shares = splitPointsDiscount([120_000, 0, 30_000], 150_000, 15_000);
    expect(shares).toEqual([
      { cents: 120_000, points: 12_000 },
      { cents: 0, points: 0 },
      { cents: 30_000, points: 3000 },
    ]);
  });

  it('refuses a discount above the order or in fractions of a cent', () => {
    expect(() => splitPointsDiscount([10_000], 10_001, 1001)).toThrow(RangeError);
    expect(() => splitPointsDiscount([10_000], 10.5, 1)).toThrow(RangeError);
  });

  it('tells loyalty points apart from the bank’s discount rules', () => {
    expect(isLoyaltyPointsDiscount({ type: 'LOYALTY_POINTS' })).toBe(true);
    expect(isLoyaltyPointsDiscount({ discountRuleId: 'LOYALTY_POINTS' })).toBe(true);
    expect(isLoyaltyPointsDiscount({ type: 'PERCENTAGE', discountRuleId: 'rule-1' })).toBe(false);
  });
});
