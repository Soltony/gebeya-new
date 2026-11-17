import { describe, expect, test } from 'vitest';
import { translator } from '@/testing/i18n';
import type { DiscountRule } from '../types';
import {
  addTier,
  describeCondition,
  describeMerchants,
  describeProducts,
  describeSchedule,
  describeTiers,
  describeValue,
  discountFormOf,
  discountRequestOf,
  emptyDiscountForm,
  setTierTo,
} from './discounts';

const options = {
  merchants: [
    { id: 'm1', name: 'Hello Beg', status: 'ACTIVE', manageable: true },
    { id: 'm2', name: 'Shoe Land', status: 'ACTIVE', manageable: true },
  ],
  categories: [
    { id: 'c1', name: 'Livestock' },
    { id: 'c2', name: 'Shoes' },
  ],
  items: [{ id: 'i1', name: 'Sheep', merchantId: 'm1', categoryId: 'c1', price: 9000 }],
};

const rule: DiscountRule = {
  id: 'r1',
  scope: 'BANK',
  name: 'Holiday week',
  type: 'PERCENTAGE',
  value: 10,
  merchantId: null,
  merchantIds: ['m2'],
  categoryIds: ['c2'],
  itemIds: null,
  minQuantity: 1,
  minAmount: 5000,
  maxDiscountAmount: 500,
  stackable: false,
  startDate: '2026-12-01',
  endDate: '2026-12-31',
  status: 'ACTIVE',
  merchant: null,
  state: 'SCHEDULED',
  supported: true,
  usage: { orders: 0, amount: 0 },
  pendingChange: null,
  canEdit: true,
  canDelete: true,
  createdAt: '2026-11-02T10:00:00.000Z',
  updatedAt: '2026-11-02T10:00:00.000Z',
};

const t = translator('marketplace.discounts');

describe('describing a discount', () => {
  test('value, condition, products, merchants and dates', () => {
    expect(describeValue(rule, t)).toBe('10% off (up to 500.00 ETB)');
    expect(describeValue({ type: 'FIXED', value: 100, maxDiscountAmount: null }, t)).toBe(
      '100.00 ETB off each item',
    );
    expect(describeValue({ type: 'FIXED_ORDER', value: 250, maxDiscountAmount: null }, t)).toBe(
      '250.00 ETB off the order',
    );
    expect(describeValue({ type: 'BUY_X_GET_Y', value: 0, maxDiscountAmount: null }, t)).toBe(
      'Buy X get Y (not applied)',
    );
    expect(describeCondition(rule, t)).toBe('Order of 5,000.00 ETB or more');
    expect(describeCondition({ minQuantity: 3, minAmount: null }, t)).toBe(
      'Order of 3 or more items',
    );
    expect(describeCondition({ minQuantity: 1, minAmount: null }, t)).toBe('No minimum');
    expect(describeProducts(rule, options, t)).toBe('Categories: Shoes');
    expect(describeProducts({ categoryIds: null, itemIds: ['i1', 'gone'] }, options, t)).toBe(
      'Items: Sheep, Removed',
    );
    expect(describeMerchants(rule, options, t)).toBe('Shoe Land');
    expect(describeMerchants({ ...rule, merchantIds: null }, options, t)).toBe('Every merchant');
    expect(describeSchedule(rule, t)).toBe('2026-12-01 to 2026-12-31');
    expect(describeSchedule({ startDate: null, endDate: null }, t)).toBe('No end date');
  });
});

describe('the form', () => {
  test('a rule round-trips through the form', () => {
    const result = discountRequestOf(discountFormOf(rule), t);
    expect(result).toEqual({
      ok: true,
      request: {
        scope: 'BANK',
        merchantId: null,
        name: 'Holiday week',
        type: 'PERCENTAGE',
        value: 10,
        merchantIds: ['m2'],
        categoryIds: ['c2'],
        itemIds: null,
        minQuantity: 1,
        minAmount: 5000,
        maxDiscountAmount: 500,
        stackable: false,
        tierBasis: null,
        tiers: null,
        startDate: '2026-12-01',
        endDate: '2026-12-31',
        status: 'ACTIVE',
      },
    });
  });

  test('a merchant discount: its own products, always stacking, a quantity condition', () => {
    const form = {
      ...emptyDiscountForm('MERCHANT', 'm1'),
      name: 'Buy 3',
      type: 'FIXED' as const,
      value: '50',
      condition: 'QUANTITY' as const,
      minQuantity: '3',
      stackable: false,
      active: false,
    };
    expect(discountRequestOf(form, t)).toMatchObject({
      ok: true,
      request: {
        merchantId: 'm1',
        minQuantity: 3,
        minAmount: null,
        stackable: true,
        status: 'INACTIVE',
      },
    });
  });

  test('an amount off the order has no cap', () => {
    const form = {
      ...emptyDiscountForm('BANK'),
      name: 'x',
      type: 'FIXED_ORDER' as const,
      value: '200',
      maxDiscountAmount: '50',
    };
    expect(discountRequestOf(form, t)).toMatchObject({
      ok: true,
      request: { maxDiscountAmount: null },
    });
  });

  test.each([
    [{ name: ' ' }, 'Give the discount a name; customers see it.'],
    [{ value: '0' }, 'The discount must be more than 0.'],
    [{ value: '150' }, 'A percentage cannot be more than 100.'],
    [{ merchantMode: 'SELECTED' as const }, 'Select at least one merchant.'],
    [{ productMode: 'ITEMS' as const }, 'Select at least one item.'],
    [
      { condition: 'QUANTITY' as const, minQuantity: '1.5' },
      'The minimum quantity must be a whole number of 1 or more.',
    ],
    [
      { condition: 'AMOUNT' as const, minAmount: '' },
      'The minimum purchase amount must be more than 0.',
    ],
    [
      { startDate: '2026-12-02', endDate: '2026-12-01' },
      'The end date cannot be before the start date.',
    ],
  ])('refuses %j', (change, error) => {
    const form = { ...emptyDiscountForm('BANK'), name: 'Sale', value: '10', ...change };
    expect(discountRequestOf(form, t)).toEqual({ ok: false, error });
  });

  test('a Buy X get Y rule must be given a type that is applied', () => {
    const form = discountFormOf({ ...rule, type: 'BUY_X_GET_Y', value: 0 });
    expect(form.type).toBe('PERCENTAGE');
    expect(discountRequestOf(form, t)).toEqual({
      ok: false,
      error: 'The discount must be more than 0.',
    });
  });
});

describe('tiers', () => {
  const tiered: DiscountRule = {
    ...rule,
    scope: 'MERCHANT',
    merchantId: 'm1',
    merchantIds: null,
    value: 5,
    minQuantity: 2,
    minAmount: null,
    maxDiscountAmount: null,
    tierBasis: 'QUANTITY',
    tiers: [
      { from: 2, to: 4, value: 5 },
      { from: 5, to: 9, value: 10 },
      { from: 10, to: null, value: 15 },
    ],
  };

  test('described as a range of values and one line per tier', () => {
    expect(describeValue(tiered, t)).toBe('5–15% off · 3 tiers');
    expect(describeCondition(tiered, t)).toBe('Tiers by number of items');
    expect(describeTiers(tiered, t)).toEqual([
      '2–4 items: 5%',
      '5–9 items: 10%',
      '10 or more items: 15%',
    ]);
    expect(
      describeTiers(
        {
          type: 'FIXED_ORDER',
          tierBasis: 'AMOUNT',
          tiers: [
            { from: 1000, to: 4999.99, value: 100 },
            { from: 5000, to: null, value: 400 },
          ],
        },
        t,
      ),
    ).toEqual(['1,000.00 ETB–4,999.99 ETB: 100.00 ETB', '5,000.00 ETB or more: 400.00 ETB']);
    expect(describeTiers(rule, t)).toBeNull();
  });

  test('a tiered rule round-trips; the first tier is the value and the minimum', () => {
    expect(discountRequestOf(discountFormOf(tiered), t)).toMatchObject({
      ok: true,
      request: {
        value: 5,
        minQuantity: 2,
        minAmount: null,
        tierBasis: 'QUANTITY',
        tiers: tiered.tiers,
      },
    });
  });

  test('amount tiers set the minimum amount', () => {
    const form = {
      ...emptyDiscountForm('BANK'),
      name: 'Spend more',
      pricing: 'TIERED' as const,
      tierBasis: 'AMOUNT' as const,
      tiers: [
        { from: '1000', to: '4999.99', value: '5' },
        { from: '5000', to: '', value: '10' },
      ],
    };
    expect(discountRequestOf(form, t)).toMatchObject({
      ok: true,
      request: { value: 5, minQuantity: 1, minAmount: 1000, tierBasis: 'AMOUNT' },
    });
  });

  test.each([
    [[], 'Add at least one tier.'],
    [
      [
        { from: '2', to: '', value: '5' },
        { from: '5', to: '', value: '10' },
      ],
      'Tier 1: only the last tier can be without an upper limit.',
    ],
    [
      [
        { from: '2', to: '5', value: '5' },
        { from: '5', to: '', value: '10' },
      ],
      'Tier 2 overlaps tier 1: it must start above 5 items.',
    ],
    [[{ from: '4', to: '2', value: '5' }], 'Tier 1: "To" cannot be less than "From".'],
    [
      [{ from: '1.5', to: '', value: '5' }],
      'Tier 1: "From" must be a whole number of items, 1 or more.',
    ],
    [[{ from: '2', to: '', value: '120' }], 'Tier 1: a percentage cannot be more than 100.'],
    [[{ from: '2', to: '', value: '' }], 'Tier 1: the discount must be more than 0.'],
  ])('refuses tiers %j', (tiers, error) => {
    const form = {
      ...emptyDiscountForm('MERCHANT', 'm1'),
      name: 'x',
      pricing: 'TIERED' as const,
      tiers,
    };
    expect(discountRequestOf(form, t)).toEqual({ ok: false, error });
  });

  test('editing: the next tier starts just above, unless its start was typed in', () => {
    const rows = [
      { from: '2', to: '4', value: '5' },
      { from: '5', to: '', value: '10' },
    ];
    expect(setTierTo(rows, 0, '6', 'QUANTITY')[1]!.from).toBe('7');
    expect(setTierTo([rows[0]!, { ...rows[1]!, from: '9' }], 0, '6', 'QUANTITY')[1]!.from).toBe(
      '9',
    );
    expect(
      setTierTo(
        [
          { from: '1000', to: '', value: '' },
          { from: '', to: '', value: '' },
        ],
        0,
        '4999.99',
        'AMOUNT',
      )[1]!.from,
    ).toBe('5000');
    expect(addTier([{ from: '2', to: '4', value: '5' }], 'QUANTITY')).toEqual([
      { from: '2', to: '4', value: '5' },
      { from: '5', to: '', value: '' },
    ]);
    expect(addTier([{ from: '2', to: '', value: '5' }], 'QUANTITY')[1]!.from).toBe('');
  });
});
