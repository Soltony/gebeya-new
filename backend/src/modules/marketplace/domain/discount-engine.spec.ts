import { describe, expect, test } from 'vitest';
import {
  allocateCents,
  applyDiscounts,
  offersFor,
  ruleCoversLine,
  unitDiscount,
  type PricingLine,
} from './discount-engine.js';
import { toDiscountRule, type DiscountRule } from './discount-rules.js';

const NOW = new Date(2026, 10, 15, 12, 0, 0);

function rule(overrides: Partial<DiscountRule> & Pick<DiscountRule, 'id'>): DiscountRule {
  return {
    name: overrides.id,
    type: 'PERCENTAGE',
    value: 10,
    merchantId: 'shop',
    merchantIds: null,
    categoryIds: null,
    itemIds: null,
    minQuantity: 1,
    minAmount: null,
    maxDiscountAmount: null,
    stackable: true,
    tierBasis: null,
    tiers: null,
    startDate: null,
    endDate: null,
    status: 'ACTIVE',
    ...overrides,
  };
}

const bank = (overrides: Partial<DiscountRule> & Pick<DiscountRule, 'id'>) =>
  rule({ merchantId: null, ...overrides });

// Two shoes and a bag from "shop", a phone from "rival".
const shoe: PricingLine = {
  itemId: 'shoe',
  merchantId: 'shop',
  categoryId: 'shoes',
  quantity: 1,
  unitPrice: 1000,
};
const boot: PricingLine = {
  itemId: 'boot',
  merchantId: 'shop',
  categoryId: 'shoes',
  quantity: 1,
  unitPrice: 1500,
};
const bag: PricingLine = {
  itemId: 'bag',
  merchantId: 'shop',
  categoryId: 'bags',
  quantity: 1,
  unitPrice: 800,
};
const phone: PricingLine = {
  itemId: 'phone',
  merchantId: 'rival',
  categoryId: 'phones',
  quantity: 1,
  unitPrice: 9000,
};

const amounts = (order: ReturnType<typeof applyDiscounts>) => order.lines.map((l) => l.discount);

describe('applyDiscounts', () => {
  test('without rules every line keeps its regular price', () => {
    const order = applyDiscounts([shoe, { ...bag, quantity: 2 }], [], NOW);
    expect(order).toMatchObject({ subtotal: 2600, discount: 0, total: 2600 });
    expect(order.lines[1]).toEqual({ subtotal: 1600, discount: 0, total: 1600, discounts: [] });
  });

  test('a percentage comes off each covered line', () => {
    const order = applyDiscounts([shoe, bag], [rule({ id: 'p', value: 15 })], NOW);
    expect(amounts(order)).toEqual([150, 120]);
    expect(order.total).toBe(1530);
    expect(order.lines[0]!.discounts).toEqual([
      { ruleId: 'p', scope: 'MERCHANT', name: 'p', type: 'PERCENTAGE', value: 15, amount: 150 },
    ]);
  });

  test('a fixed amount comes off every unit, as the catalogue shows it', () => {
    const order = applyDiscounts(
      [{ ...shoe, quantity: 3 }],
      [rule({ id: 'f', type: 'FIXED', value: 100 })],
      NOW,
    );
    expect(order.lines[0]).toMatchObject({ subtotal: 3000, discount: 300, total: 2700 });
  });

  test('no line goes below zero', () => {
    const order = applyDiscounts([bag], [rule({ id: 'f', type: 'FIXED', value: 5000 })], NOW);
    expect(order.lines[0]).toMatchObject({ discount: 800, total: 0 });
  });

  test('an amount off the order is shared by the covered lines and adds up to the cent', () => {
    const order = applyDiscounts(
      [shoe, { ...boot, unitPrice: 1000 }, { ...bag, unitPrice: 1000 }],
      [rule({ id: 'o', type: 'FIXED_ORDER', value: 100 })],
      NOW,
    );
    expect(order.discount).toBe(100);
    expect(amounts(order)).toEqual([33.34, 33.33, 33.33]);
    const uneven = applyDiscounts(
      [shoe, { ...bag, unitPrice: 333.33 }],
      [rule({ id: 'o', type: 'FIXED_ORDER', value: 100 })],
      NOW,
    );
    expect(amounts(uneven)).toEqual([75, 25]);
  });

  test('an amount off the order never exceeds what the covered lines cost', () => {
    const order = applyDiscounts([bag], [rule({ id: 'o', type: 'FIXED_ORDER', value: 5000 })], NOW);
    expect(order.total).toBe(0);
  });

  test('the cap limits a percentage over the whole order', () => {
    const order = applyDiscounts(
      [shoe, boot],
      [rule({ id: 'p', value: 50, maxDiscountAmount: 500 })],
      NOW,
    );
    expect(order.discount).toBe(500);
    expect(amounts(order)).toEqual([200, 300]);
  });

  test('a merchant discount reaches only its own products', () => {
    const order = applyDiscounts([shoe, phone], [rule({ id: 'p' })], NOW);
    expect(amounts(order)).toEqual([100, 0]);
  });

  test('a bank discount reaches every merchant, or the merchants it lists', () => {
    expect(amounts(applyDiscounts([shoe, phone], [bank({ id: 'b' })], NOW))).toEqual([100, 900]);
    expect(
      amounts(applyDiscounts([shoe, phone], [bank({ id: 'b', merchantIds: ['rival'] })], NOW)),
    ).toEqual([0, 900]);
  });

  test('targets: listed items and the items of listed categories', () => {
    const r = rule({ id: 'p', categoryIds: ['bags'], itemIds: ['boot'] });
    expect(amounts(applyDiscounts([shoe, boot, bag], [r], NOW))).toEqual([0, 150, 80]);
  });

  test('an empty list matches nothing rather than everything', () => {
    expect(amounts(applyDiscounts([shoe], [rule({ id: 'p', itemIds: [] })], NOW))).toEqual([0]);
    expect(amounts(applyDiscounts([shoe], [bank({ id: 'b', merchantIds: [] })], NOW))).toEqual([0]);
  });

  test('the minimum quantity counts units of every covered line', () => {
    const r = rule({ id: 'p', categoryIds: ['shoes'], minQuantity: 3 });
    expect(amounts(applyDiscounts([shoe, { ...boot, quantity: 2 }, bag], [r], NOW))).toEqual([
      100, 300, 0,
    ]);
    expect(amounts(applyDiscounts([shoe, boot, { ...bag, quantity: 5 }], [r], NOW))).toEqual([
      0, 0, 0,
    ]);
  });

  test('the minimum amount counts covered lines at regular prices', () => {
    const r = rule({ id: 'o', type: 'FIXED_ORDER', value: 200, minAmount: 2500 });
    expect(applyDiscounts([shoe, boot], [r], NOW).discount).toBe(200);
    expect(applyDiscounts([shoe, bag], [r], NOW).discount).toBe(0);
  });

  test('a line gets one merchant discount: the one saving the most', () => {
    const order = applyDiscounts(
      [{ ...shoe, quantity: 2 }],
      [rule({ id: 'small', value: 5 }), rule({ id: 'big', type: 'FIXED', value: 150 })],
      NOW,
    );
    expect(order.lines[0]!.discounts.map((d) => [d.ruleId, d.amount])).toEqual([['big', 300]]);
  });

  test('the next best merchant discount still applies to the lines left free', () => {
    const order = applyDiscounts(
      [{ ...boot, quantity: 2 }, bag],
      [
        rule({ id: 'half', value: 50, itemIds: ['boot'] }),
        rule({ id: 'order', type: 'FIXED_ORDER', value: 300 }),
      ],
      NOW,
    );
    expect(order.lines.map((l) => l.discounts.map((d) => [d.ruleId, d.amount]))).toEqual([
      [['half', 1500]],
      [['order', 300]],
    ]);
  });

  test('bank discounts come after merchant ones, on the price left', () => {
    const order = applyDiscounts(
      [shoe],
      [bank({ id: 'b', value: 10 }), rule({ id: 'm', value: 10 })],
      NOW,
    );
    expect(order.lines[0]!.discounts.map((d) => [d.scope, d.amount])).toEqual([
      ['MERCHANT', 100],
      ['BANK', 90],
    ]);
    expect(order.total).toBe(810);
  });

  test('a bank discount that does not stack skips lines with a merchant discount', () => {
    const order = applyDiscounts(
      [shoe, bag],
      [rule({ id: 'm', itemIds: ['shoe'] }), bank({ id: 'b', value: 20, stackable: false })],
      NOW,
    );
    expect(order.lines.map((l) => l.discounts.map((d) => d.ruleId))).toEqual([['m'], ['b']]);
  });

  test('a bank discount that does not stack counts only the lines it may take for its conditions', () => {
    const order = applyDiscounts(
      [shoe, bag],
      [rule({ id: 'm', itemIds: ['shoe'] }), bank({ id: 'b', stackable: false, minAmount: 1000 })],
      NOW,
    );
    expect(order.lines.map((l) => l.discounts.map((d) => d.ruleId))).toEqual([['m'], []]);
  });

  test('only live rules apply: dates and status', () => {
    const rules = [
      rule({ id: 'later', startDate: new Date(2026, 10, 16) }),
      rule({ id: 'over', endDate: new Date(2026, 10, 14) }),
      rule({ id: 'paused', status: 'INACTIVE' }),
    ];
    expect(applyDiscounts([shoe], rules, NOW).discount).toBe(0);
    const lastDay = rule({
      id: 'today',
      value: 5,
      startDate: new Date(2026, 10, 15),
      endDate: new Date(2026, 10, 15),
    });
    expect(applyDiscounts([shoe], [lastDay], new Date(2026, 10, 15, 23, 30)).discount).toBe(50);
  });

  test('equal savings go to the same rule every time', () => {
    const rules = [rule({ id: 'b' }), rule({ id: 'a' })];
    expect(applyDiscounts([shoe], rules, NOW).lines[0]!.discounts[0]!.ruleId).toBe('a');
    expect(applyDiscounts([shoe], [...rules].reverse(), NOW).lines[0]!.discounts[0]!.ruleId).toBe(
      'a',
    );
  });

  test("the original application's rows keep their meaning", () => {
    const stored = {
      id: 'old',
      name: 'Old',
      value: 10,
      merchantId: 'shop',
      itemId: null,
      categoryId: 'bags',
      merchantIds: null,
      categoryIds: null,
      itemIds: null,
      minQuantity: 1,
      minAmount: null,
      maxDiscountAmount: null,
      stackable: true,
      tiers: null,
      startDate: null,
      endDate: null,
      status: 'ACTIVE',
    };
    const percent = toDiscountRule({ ...stored, type: 'PERCENT' });
    expect(amounts(applyDiscounts([shoe, bag], [percent], NOW))).toEqual([0, 80]);
    const buyGet = toDiscountRule({ ...stored, type: 'BUY_X_GET_Y' });
    expect(applyDiscounts([bag], [buyGet], NOW).discount).toBe(0);
  });
});

describe('ruleCoversLine', () => {
  test('a merchant rule ignores a merchant list', () => {
    expect(ruleCoversLine(rule({ id: 'm', merchantIds: ['rival'] }), shoe)).toBe(true);
  });

  test('an item without a category only matches by item', () => {
    const r = rule({ id: 'm', categoryIds: ['shoes'] });
    expect(ruleCoversLine(r, { ...shoe, categoryId: null })).toBe(false);
  });
});

describe('allocateCents', () => {
  test('parts add up and follow the weights', () => {
    expect(allocateCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateCents(10, [0, 5, 5])).toEqual([0, 5, 5]);
  });

  test('nothing to share, or nothing to share it over', () => {
    expect(allocateCents(0, [3, 4])).toEqual([0, 0]);
    expect(allocateCents(50, [0, 0])).toEqual([0, 0]);
  });
});

describe('offersFor', () => {
  test('live rules covering the item, merchant ones first', () => {
    const rules = [
      bank({ id: 'b', name: 'Bank week' }),
      rule({ id: 'm', name: 'Buy 3', minQuantity: 3 }),
      rule({ id: 'other', name: 'Bags', categoryIds: ['bags'] }),
      rule({ id: 'off', name: 'Paused', status: 'INACTIVE' }),
    ];
    expect(offersFor(shoe, rules, NOW)).toEqual([
      expect.objectContaining({ id: 'm', scope: 'MERCHANT', minQuantity: 3 }),
      expect.objectContaining({ id: 'b', scope: 'BANK', minQuantity: 1 }),
    ]);
  });
});

describe('unitDiscount', () => {
  test('a single percentage shows as one', () => {
    expect(unitDiscount(shoe, 1000, [rule({ id: 'p', name: 'Sale' })], NOW)).toEqual({
      discountedPrice: 900,
      bestDiscount: { type: 'PERCENTAGE', value: 10, name: 'Sale' },
    });
  });

  test('a capped percentage, or a merchant and a bank discount together, show the amount', () => {
    expect(
      unitDiscount(shoe, 1000, [rule({ id: 'p', value: 50, maxDiscountAmount: 100 })], NOW),
    ).toEqual({ discountedPrice: 900, bestDiscount: { type: 'FIXED', value: 100, name: 'p' } });
    expect(
      unitDiscount(
        shoe,
        1000,
        [rule({ id: 'm', name: 'Shop' }), bank({ id: 'b', name: 'Bank' })],
        NOW,
      ),
    ).toEqual({
      discountedPrice: 810,
      bestDiscount: { type: 'FIXED', value: 190, name: 'Shop + Bank' },
    });
  });

  test('conditions one unit does not meet show no discount', () => {
    expect(unitDiscount(shoe, 1000, [rule({ id: 'p', minQuantity: 2 })], NOW)).toBeNull();
  });
});

describe('tiered discounts', () => {
  const byUnits = rule({
    id: 't',
    name: 'Buy more',
    tierBasis: 'QUANTITY',
    tiers: [
      { from: 2, to: 3, value: 5 },
      { from: 4, to: 9, value: 10 },
      { from: 12, to: null, value: 20 },
    ],
  });

  test('the range the units fall in sets the value, both ends included', () => {
    const at = (quantity: number) => applyDiscounts([{ ...shoe, quantity }], [byUnits], NOW);
    expect(at(1).discount).toBe(0);
    expect(at(2).discount).toBe(100); // 5% of 2,000
    expect(at(3).discount).toBe(150);
    expect(at(4).discount).toBe(400); // 10% of 4,000
    expect(at(9).discount).toBe(900);
    expect(at(10).discount).toBe(0); // between two ranges
    expect(at(12).discount).toBe(2400); // 20%, no upper limit
    expect(at(4).lines[0]!.discounts).toEqual([
      {
        ruleId: 't',
        scope: 'MERCHANT',
        name: 'Buy more',
        type: 'PERCENTAGE',
        value: 10,
        amount: 400,
      },
    ]);
  });

  test('units are counted over every line the rule covers', () => {
    // A shoe and three bags: 4 units, so 10% off each line.
    expect(amounts(applyDiscounts([shoe, { ...bag, quantity: 3 }], [byUnits], NOW))).toEqual([
      100, 240,
    ]);
  });

  test('amount ranges count regular prices', () => {
    const bySpend = rule({
      id: 's',
      type: 'FIXED_ORDER',
      tierBasis: 'AMOUNT',
      tiers: [
        { from: 1000, to: 2499.99, value: 100 },
        { from: 2500, to: 5000, value: 300 },
      ],
    });
    const spend = (line: PricingLine, quantity: number) =>
      applyDiscounts([{ ...line, quantity }], [bySpend], NOW).discount;
    expect(spend(bag, 1)).toBe(0); // 800
    expect(spend(bag, 2)).toBe(100); // 1,600
    expect(spend(bag, 3)).toBe(100); // 2,400
    expect(spend(bag, 4)).toBe(300); // 3,200
    expect(spend(shoe, 5)).toBe(300); // 5,000: the upper end is included
    expect(spend(bag, 7)).toBe(0); // 5,600: above the last range
  });

  test('a tiered rule competes with other discounts at its tier’s value', () => {
    const flat = rule({ id: 'flat', value: 8 });
    const winner = (quantity: number) =>
      applyDiscounts([{ ...shoe, quantity }], [byUnits, flat], NOW).lines[0]!.discounts[0]!.ruleId;
    expect(winner(2)).toBe('flat'); // 8% beats 5%
    expect(winner(4)).toBe('t'); // 10% beats 8%
  });

  test('a malformed stored list never applies', () => {
    const stored = toDiscountRule({
      id: 'bad',
      name: 'Bad',
      type: 'PERCENTAGE',
      value: 10,
      merchantId: 'shop',
      itemId: null,
      categoryId: null,
      merchantIds: null,
      categoryIds: null,
      itemIds: null,
      minQuantity: 1,
      minAmount: null,
      maxDiscountAmount: null,
      stackable: true,
      tiers: '{oops',
      startDate: null,
      endDate: null,
      status: 'ACTIVE',
    });
    expect(applyDiscounts([{ ...shoe, quantity: 5 }], [stored], NOW).discount).toBe(0);
  });

  test('offers carry the ranges, and the catalogue shows the one a single unit falls in', () => {
    expect(offersFor(shoe, [byUnits], NOW)[0]).toMatchObject({
      tierBasis: 'QUANTITY',
      tiers: byUnits.tiers,
    });
    expect(offersFor(shoe, [rule({ id: 'p' })], NOW)[0]).toMatchObject({
      tierBasis: null,
      tiers: null,
    });
    const fromOne = rule({
      id: 'one',
      tierBasis: 'QUANTITY',
      tiers: [
        { from: 1, to: 2, value: 5 },
        { from: 3, to: null, value: 15 },
      ],
    });
    expect(unitDiscount(shoe, 1000, [fromOne], NOW)).toEqual({
      discountedPrice: 950,
      bestDiscount: { type: 'PERCENTAGE', value: 5, name: 'one' },
    });
    expect(unitDiscount(shoe, 1000, [byUnits], NOW)).toBeNull();
  });
});
