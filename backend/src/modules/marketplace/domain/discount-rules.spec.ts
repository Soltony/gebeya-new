import { describe, expect, test } from 'vitest';
import {
  discountState,
  normalizeDiscountEndDate,
  normalizeDiscountStartDate,
  parseDiscountInput,
  parseIdList,
  parseTiers,
  serializeTiers,
  toDiscountRule,
} from './discount-rules.js';

const valid = {
  name: ' Holiday sale ',
  type: 'PERCENTAGE',
  value: '10',
  categoryIds: ['shoes', 'shoes', 'bags'],
  minQuantity: 2,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
};

describe('parseDiscountInput', () => {
  test('a valid merchant rule, tidied', () => {
    const result = parseDiscountInput(valid, 'MERCHANT');
    expect(result).toEqual({
      ok: true,
      value: {
        name: 'Holiday sale',
        type: 'PERCENTAGE',
        value: 10,
        merchantIds: null,
        categoryIds: ['shoes', 'bags'],
        itemIds: null,
        minQuantity: 2,
        minAmount: null,
        maxDiscountAmount: null,
        stackable: true,
        tierBasis: null,
        tiers: null,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        status: 'ACTIVE',
      },
    });
  });

  test('a bank rule keeps its merchants and its stacking choice', () => {
    const result = parseDiscountInput(
      { ...valid, merchantIds: ['m1'], stackable: false, minAmount: 5000 },
      'BANK',
    );
    expect(result).toMatchObject({
      ok: true,
      value: { merchantIds: ['m1'], stackable: false, minAmount: 5000 },
    });
  });

  test('merchant rules always stack and never list merchants', () => {
    expect(parseDiscountInput({ ...valid, stackable: false }, 'MERCHANT')).toMatchObject({
      value: { stackable: true },
    });
    expect(parseDiscountInput({ ...valid, merchantIds: ['m2'] }, 'MERCHANT')).toEqual({
      ok: false,
      error: 'A merchant discount applies to its own products only.',
    });
  });

  test('an amount off the order has no separate cap', () => {
    const result = parseDiscountInput(
      { ...valid, type: 'FIXED_ORDER', value: 500, maxDiscountAmount: 100 },
      'BANK',
    );
    expect(result).toMatchObject({ ok: true, value: { maxDiscountAmount: null } });
  });

  test.each([
    [{ name: '' }, 'Give the discount a name; customers see it.'],
    [
      { type: 'BUY_X_GET_Y' },
      'Choose a percentage, an amount off each item, or an amount off the order.',
    ],
    [{ value: 0 }, 'The discount must be more than 0.'],
    [{ value: 101 }, 'A percentage cannot be more than 100.'],
    [{ categoryIds: [] }, 'Select at least one category, or apply the discount to every product.'],
    [{ itemIds: [3] }, 'The selected merchants, categories or items are not valid.'],
    [{ minQuantity: 1.5 }, 'The minimum quantity must be a whole number of 1 or more.'],
    [{ minAmount: -1 }, 'The minimum purchase amount must be more than 0.'],
    [{ maxDiscountAmount: 'abc' }, 'The most a discount takes off must be more than 0.'],
    [{ startDate: '2026-12-01T00:00:00.000Z' }, 'Enter dates as YYYY-MM-DD.'],
    [{ endDate: '2026-11-30' }, 'The end date cannot be before the start date.'],
    [{ status: 'DELETED' }, 'The status must be ACTIVE or INACTIVE.'],
  ])('refuses %j', (change, error) => {
    expect(parseDiscountInput({ ...valid, ...change }, 'MERCHANT')).toEqual({ ok: false, error });
  });
});

describe('toDiscountRule', () => {
  const row = {
    id: 'r',
    name: 'R',
    type: 'fixed',
    value: 50,
    merchantId: null,
    itemId: 'legacy-item',
    categoryId: 'legacy-category',
    merchantIds: '["m1"]',
    categoryIds: null,
    itemIds: null,
    minQuantity: 0,
    minAmount: 0,
    maxDiscountAmount: null,
    stackable: true,
    tiers: null,
    startDate: null,
    endDate: null,
    status: 'active',
  };

  test('older rows: one item wins over its category', () => {
    expect(toDiscountRule(row)).toMatchObject({
      type: 'FIXED',
      merchantIds: ['m1'],
      itemIds: ['legacy-item'],
      categoryIds: null,
      minQuantity: 1,
      minAmount: null,
      status: 'ACTIVE',
    });
  });

  test('the lists win over the older columns', () => {
    expect(toDiscountRule({ ...row, itemIds: '["a","b"]' }).itemIds).toEqual(['a', 'b']);
  });

  test('a merchant rule has no merchant list', () => {
    expect(toDiscountRule({ ...row, merchantId: 'shop' }).merchantIds).toBeNull();
  });
});

describe('tiers', () => {
  const rowWithTiers = {
    id: 't',
    name: 'T',
    type: 'PERCENTAGE',
    value: 5,
    merchantId: 'shop',
    itemId: null,
    categoryId: null,
    merchantIds: null,
    categoryIds: null,
    itemIds: null,
    minQuantity: 1,
    minAmount: 100,
    maxDiscountAmount: null,
    stackable: true,
    tiers: null as string | null,
    startDate: null,
    endDate: null,
    status: 'ACTIVE',
  };
  const tiered = (tiers: unknown, tierBasis: unknown = 'QUANTITY', type = 'PERCENTAGE') =>
    parseDiscountInput({ ...valid, type, tierBasis, tiers }, 'MERCHANT');

  test('the first tier sets the value and the minimum', () => {
    const result = tiered(
      [
        { from: '2', to: '4', value: '5' },
        { from: 5, to: '', value: 10 },
      ],
      'quantity',
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        value: 5,
        minQuantity: 2,
        minAmount: null,
        tierBasis: 'QUANTITY',
        tiers: [
          { from: 2, to: 4, value: 5 },
          { from: 5, to: null, value: 10 },
        ],
      },
    });
  });

  test('amount tiers keep cents and set the minimum amount', () => {
    expect(
      tiered(
        [
          { from: 1000, to: 4999.991, value: 50 },
          { from: 5000, to: null, value: 300 },
        ],
        'AMOUNT',
        'FIXED_ORDER',
      ),
    ).toMatchObject({
      ok: true,
      value: {
        value: 50,
        minQuantity: 1,
        minAmount: 1000,
        maxDiscountAmount: null,
        tiers: [
          { from: 1000, to: 4999.99, value: 50 },
          { from: 5000, to: null, value: 300 },
        ],
      },
    });
  });

  test('without tiers the rule has one value', () => {
    expect(parseDiscountInput(valid, 'MERCHANT')).toMatchObject({
      value: { tierBasis: null, tiers: null },
    });
  });

  test('refusals', () => {
    expect(tiered([])).toEqual({ ok: false, error: 'Add at least one tier.' });
    expect(tiered([{ from: 1, to: 3, value: 5 }], 'WEIGHT')).toMatchObject({
      error: 'Choose what the tiers count: the number of items or the amount spent.',
    });
    expect(tiered([{ from: 1.5, to: 3, value: 5 }])).toMatchObject({
      error: 'Tier 1: "From" must be a whole number of items, 1 or more.',
    });
    expect(tiered([{ from: 4, to: 3, value: 5 }])).toMatchObject({
      error: 'Tier 1: "To" cannot be less than "From".',
    });
    expect(
      tiered([
        { from: 2, to: null, value: 5 },
        { from: 5, to: 9, value: 10 },
      ]),
    ).toMatchObject({ error: 'Tier 1: only the last tier can be without an upper limit.' });
    expect(
      tiered([
        { from: 2, to: 5, value: 5 },
        { from: 5, to: 9, value: 10 },
      ]),
    ).toMatchObject({ error: 'Tier 2 overlaps tier 1: it must start above 5 items.' });
    expect(tiered([{ from: 1, to: 3, value: 150 }])).toMatchObject({
      error: 'Tier 1: a percentage cannot be more than 100.',
    });
    expect(tiered([{ from: 1, to: 3, value: 0 }])).toMatchObject({
      error: 'Tier 1: the discount must be more than 0.',
    });
    expect(
      tiered(
        Array.from({ length: 11 }, (_, i) => ({ from: i * 10 + 1, to: i * 10 + 9, value: 5 })),
      ),
    ).toMatchObject({ error: 'A discount can have at most 10 tiers.' });
  });

  test('stored: absent, round trip, malformed', () => {
    expect(parseTiers(null)).toBeNull();
    const stored = serializeTiers('AMOUNT', [{ from: 100, to: null, value: 5 }]);
    expect(parseTiers(stored)).toEqual({
      basis: 'AMOUNT',
      tiers: [{ from: 100, to: null, value: 5 }],
    });
    expect(serializeTiers(null, null)).toBeNull();
    expect(parseTiers('{oops')).toEqual({ basis: 'QUANTITY', tiers: [] });
    expect(parseTiers('{"basis":"QUANTITY","tiers":[{"from":"2"}]}')).toEqual({
      basis: 'QUANTITY',
      tiers: [],
    });
    expect(toDiscountRule({ ...rowWithTiers, tiers: stored })).toMatchObject({
      tierBasis: 'AMOUNT',
      tiers: [{ from: 100, to: null, value: 5 }],
    });
  });
});

describe('parseIdList', () => {
  test('absent, stored, malformed', () => {
    expect(parseIdList(null)).toBeNull();
    expect(parseIdList('["a",1,"b"]')).toEqual(['a', 'b']);
    expect(parseIdList('{oops')).toEqual([]);
  });
});

describe('dates', () => {
  test('a day runs from its first to its last local instant', () => {
    expect(normalizeDiscountStartDate('2026-12-01')).toEqual(new Date(2026, 11, 1, 0, 0, 0, 0));
    expect(normalizeDiscountEndDate('2026-12-31')).toEqual(new Date(2026, 11, 31, 23, 59, 59, 999));
    expect(normalizeDiscountEndDate(null)).toBeNull();
  });

  test('state at a moment', () => {
    const now = new Date(2026, 11, 10, 9, 0);
    const base = { status: 'ACTIVE', startDate: null, endDate: null };
    expect(discountState(base, now)).toBe('ACTIVE');
    expect(discountState({ ...base, startDate: new Date(2026, 11, 11) }, now)).toBe('SCHEDULED');
    expect(discountState({ ...base, endDate: new Date(2026, 11, 9) }, now)).toBe('EXPIRED');
    expect(discountState({ ...base, endDate: new Date(2026, 11, 10) }, now)).toBe('ACTIVE');
    expect(discountState({ ...base, status: 'INACTIVE' }, now)).toBe('INACTIVE');
  });
});
