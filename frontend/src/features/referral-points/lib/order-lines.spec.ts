import { describe, expect, it } from 'vitest';
import { lineBeforePoints } from './order-lines';

describe('an order line before loyalty points', () => {
  it('adds the points back, so the lines less the points row make the total', () => {
    // 1,000 ETB, 100 off from the shop, then 800 ETB of points: 100 left to pay.
    const line = {
      lineTotal: 100,
      discounts: [
        { type: 'PERCENTAGE', amount: 100 },
        { type: 'LOYALTY_POINTS', amount: 800 },
      ],
    };

    expect(lineBeforePoints(line)).toBe(900);
    expect(lineBeforePoints(line) - 800).toBe(line.lineTotal);
  });

  it('keeps the line as it is without points, or without discounts at all', () => {
    expect(lineBeforePoints({ lineTotal: 450, discounts: [{ type: 'FIXED', amount: 50 }] })).toBe(
      450,
    );
    expect(lineBeforePoints({ lineTotal: 450 })).toBe(450);
    expect(lineBeforePoints({ lineTotal: 450, discounts: null })).toBe(450);
  });

  it('counts in whole cents', () => {
    expect(
      lineBeforePoints({ lineTotal: 0.1, discounts: [{ type: 'LOYALTY_POINTS', amount: 0.2 }] }),
    ).toBe(0.3);
  });
});
