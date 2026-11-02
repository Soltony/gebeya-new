import { describe, expect, test } from 'vitest';
import {
  discountState,
  normalizeDiscountEndDate,
  normalizeDiscountStartDate,
  parseDiscountInput,
  parseIdList,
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
