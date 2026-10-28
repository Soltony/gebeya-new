import { describe, expect, test } from 'vitest';
import {
  canHoldStockFor,
  parseStockQuantity,
  planCombinationStock,
  type StockItem,
  type StockLocationRef,
} from './combination-inventory.js';

// Shoe with Size (s36, s37) and Color (red, black).
const item: StockItem = {
  merchantId: 'm1',
  optionValues: [
    { id: 's36', groupId: 'size' },
    { id: 's37', groupId: 'size' },
    { id: 'red', groupId: 'color' },
    { id: 'black', groupId: 'color' },
  ],
};

const locations: StockLocationRef[] = [
  { id: 'shop', name: 'Bole shop', merchantId: 'm1' },
  { id: 'store', name: 'Main store', merchantId: 'm1' },
  { id: 'hub', name: 'Bank hub', merchantId: null },
  { id: 'rival', name: 'Rival shop', merchantId: 'm2' },
];

const plan = (inputs: unknown[]) => planCombinationStock(item, locations, inputs);

describe('parseStockQuantity', () => {
  test('takes whole numbers of 0 or more, as numbers or strings', () => {
    expect(parseStockQuantity(5)).toBe(5);
    expect(parseStockQuantity(' 12 ')).toBe(12);
    expect(parseStockQuantity('0')).toBe(0);
  });

  test('blank is 0, the form default', () => {
    expect(parseStockQuantity('')).toBe(0);
    expect(parseStockQuantity(undefined)).toBe(0);
    expect(parseStockQuantity(null)).toBe(0);
  });

  test('rejects negatives, fractions, text and values past the Int column', () => {
    expect(parseStockQuantity('-1')).toBeNull();
    expect(parseStockQuantity('2.5')).toBeNull();
    expect(parseStockQuantity('ten')).toBeNull();
    expect(parseStockQuantity(2_147_483_648)).toBeNull();
  });
});

describe('canHoldStockFor', () => {
  test("the item's own merchant's locations and shared ones only", () => {
    expect(canHoldStockFor(item, locations[0]!)).toBe(true);
    expect(canHoldStockFor(item, locations[2]!)).toBe(true);
    expect(canHoldStockFor(item, locations[3]!)).toBe(false);
  });
});

describe('planCombinationStock', () => {
  test('derives the key from the sorted ids, whatever key the caller sent', () => {
    const result = plan([
      {
        locationId: 'shop',
        optionValueIds: ['s36', 'red', 's36'],
        combinationKey: 'anything',
        quantityAvailable: '4',
      },
    ]);
    expect(result).toEqual({
      ok: true,
      rows: [
        {
          locationId: 'shop',
          combinationKey: 'red|s36',
          optionValueIds: ['red', 's36'],
          quantityAvailable: 4,
        },
      ],
    });
  });

  test('the same combination may be stocked at several locations', () => {
    const result = plan([
      { locationId: 'shop', optionValueIds: ['s36', 'red'], quantityAvailable: 1 },
      { locationId: 'hub', optionValueIds: ['red', 's36'], quantityAvailable: 2 },
    ]);
    expect(result.ok && result.rows.map((r) => r.locationId)).toEqual(['shop', 'hub']);
  });

  test('no rows is a valid save: it clears the stock', () => {
    expect(plan([])).toEqual({ ok: true, rows: [] });
  });

  test('rejects a repeated combination at one location, naming both rows', () => {
    const result = plan([
      { locationId: 'shop', optionValueIds: ['s36', 'red'], quantityAvailable: 1 },
      { locationId: 'store', optionValueIds: ['s36', 'red'], quantityAvailable: 1 },
      { locationId: 'shop', optionValueIds: ['red', 's36'], quantityAvailable: 3 },
    ]);
    expect(result).toEqual({
      ok: false,
      error: 'Row 3 has the same attribute values and location as row 1.',
    });
  });

  test("rejects another merchant's location", () => {
    const result = plan([{ locationId: 'rival', optionValueIds: ['s36'], quantityAvailable: 1 }]);
    expect(result).toEqual({ ok: false, error: 'Row 1: Rival shop belongs to another merchant.' });
  });

  test('rejects a missing or unknown location', () => {
    expect(plan([{ optionValueIds: ['s36'] }])).toMatchObject({ ok: false });
    expect(plan([{ locationId: 'gone', optionValueIds: ['s36'] }])).toEqual({
      ok: false,
      error: 'Row 1: the stock location no longer exists.',
    });
  });

  test("rejects values that are not the item's, and two values of one attribute", () => {
    expect(plan([{ locationId: 'shop', optionValueIds: ['s36', 'blue'] }])).toEqual({
      ok: false,
      error: "Row 1: an attribute value is not one of this item's values.",
    });
    expect(plan([{ locationId: 'shop', optionValueIds: ['s36', 's37'] }])).toEqual({
      ok: false,
      error: 'Row 1: pick only one value per attribute.',
    });
  });

  test('rejects a row without values, and a bad quantity', () => {
    expect(plan([{ locationId: 'shop', optionValueIds: [] }])).toEqual({
      ok: false,
      error: 'Row 1: choose the attribute values this stock is for.',
    });
    expect(plan([null])).toMatchObject({ ok: false });
    expect(
      plan([{ locationId: 'shop', optionValueIds: ['red'], quantityAvailable: '-3' }]),
    ).toEqual({ ok: false, error: 'Row 1: quantity must be a whole number of 0 or more.' });
  });
});
