import { describe, expect, test } from 'vitest';
import type { DiscountRule } from '../types';
import {
  describeCondition,
  describeMerchants,
  describeProducts,
  describeSchedule,
  describeValue,
  discountFormOf,
  discountRequestOf,
  emptyDiscountForm,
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

describe('describing a discount', () => {
  test('value, condition, products, merchants and dates', () => {
    expect(describeValue(rule)).toBe('10% off (up to 500.00 ETB)');
    expect(describeValue({ type: 'FIXED', value: 100, maxDiscountAmount: null })).toBe(
      '100.00 ETB off each item',
    );
    expect(describeValue({ type: 'FIXED_ORDER', value: 250, maxDiscountAmount: null })).toBe(
      '250.00 ETB off the order',
    );
    expect(describeValue({ type: 'BUY_X_GET_Y', value: 0, maxDiscountAmount: null })).toBe(
      'Buy X get Y (not applied)',
    );
    expect(describeCondition(rule)).toBe('Order of 5,000.00 ETB or more');
    expect(describeCondition({ minQuantity: 3, minAmount: null })).toBe('Order of 3 or more items');
    expect(describeCondition({ minQuantity: 1, minAmount: null })).toBe('No minimum');
    expect(describeProducts(rule, options)).toBe('Categories: Shoes');
    expect(describeProducts({ categoryIds: null, itemIds: ['i1', 'gone'] }, options)).toBe(
      'Items: Sheep, Removed',
    );
    expect(describeMerchants(rule, options)).toBe('Shoe Land');
    expect(describeMerchants({ ...rule, merchantIds: null }, options)).toBe('Every merchant');
    expect(describeSchedule(rule)).toBe('2026-12-01 to 2026-12-31');
    expect(describeSchedule({ startDate: null, endDate: null })).toBe('No end date');
  });
});

describe('the form', () => {
  test('a rule round-trips through the form', () => {
    const result = discountRequestOf(discountFormOf(rule));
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
    expect(discountRequestOf(form)).toMatchObject({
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
    expect(discountRequestOf(form)).toMatchObject({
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
    expect(discountRequestOf(form)).toEqual({ ok: false, error });
  });

  test('a Buy X get Y rule must be given a type that is applied', () => {
    const form = discountFormOf({ ...rule, type: 'BUY_X_GET_Y', value: 0 });
    expect(form.type).toBe('PERCENTAGE');
    expect(discountRequestOf(form)).toEqual({
      ok: false,
      error: 'The discount must be more than 0.',
    });
  });
});
