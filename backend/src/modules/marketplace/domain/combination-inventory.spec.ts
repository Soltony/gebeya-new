import { describe, expect, test } from 'vitest';
import {
  allocateStock,
  availableOf,
  canHoldStockFor,
  crossedLowStock,
  describeCombination,
  listCombinations,
  parseStockQuantity,
  planStockCounts,
  resolveCombination,
  type StockGroup,
  type StockItem,
  type StockLocationRef,
} from './combination-inventory.js';

// A shoe in Size 36/37 and Color Red/Black.
const size: StockGroup = {
  id: 'size',
  name: 'Size',
  values: [
    { id: 's36', label: '36' },
    { id: 's37', label: '37' },
  ],
};
const color: StockGroup = {
  id: 'color',
  name: 'Color',
  values: [
    { id: 'red', label: 'Red' },
    { id: 'black', label: 'Black' },
  ],
};
const shoe: StockItem = { merchantId: 'm1', groups: [size, color] };
const plain: StockItem = { merchantId: 'm1', groups: [] };

const locations: StockLocationRef[] = [
  { id: 'shop', name: 'Bole shop', merchantId: 'm1' },
  { id: 'hub', name: 'Bank hub', merchantId: null },
  { id: 'rival', name: 'Rival shop', merchantId: 'm2' },
];

describe('parseStockQuantity', () => {
  test('takes whole numbers of 0 or more; blank is 0', () => {
    expect(parseStockQuantity(5)).toBe(5);
    expect(parseStockQuantity(' 12 ')).toBe(12);
    expect(parseStockQuantity('')).toBe(0);
    expect(parseStockQuantity(null)).toBe(0);
  });

  test('rejects negatives, fractions, text, other types and values past the Int column', () => {
    for (const bad of ['-1', '2.5', 'ten', {}, true, 2_147_483_648]) {
      expect(parseStockQuantity(bad)).toBeNull();
    }
  });
});

describe('canHoldStockFor and availableOf', () => {
  test("the item's own merchant's locations and shared ones only", () => {
    expect(canHoldStockFor(shoe, locations[0]!)).toBe(true);
    expect(canHoldStockFor(shoe, locations[1]!)).toBe(true);
    expect(canHoldStockFor(shoe, locations[2]!)).toBe(false);
  });

  test('available never goes below zero', () => {
    expect(availableOf({ quantityOnHand: 5, reservedQuantity: 2 })).toBe(3);
    expect(availableOf({ quantityOnHand: 1, reservedQuantity: 2 })).toBe(0);
  });
});

describe('listCombinations', () => {
  test('every combination, in attribute order, keyed by the sorted ids', () => {
    expect(listCombinations([size, color])).toEqual([
      { key: 'red|s36', optionValueIds: ['red', 's36'], label: 'Size: 36, Color: Red' },
      { key: 'black|s36', optionValueIds: ['black', 's36'], label: 'Size: 36, Color: Black' },
      { key: 'red|s37', optionValueIds: ['red', 's37'], label: 'Size: 37, Color: Red' },
      { key: 'black|s37', optionValueIds: ['black', 's37'], label: 'Size: 37, Color: Black' },
    ]);
  });

  test('an item without attributes has one combination, the empty key', () => {
    expect(listCombinations([])).toEqual([{ key: '', optionValueIds: [], label: '' }]);
  });

  test('attributes without values take no part', () => {
    const empty: StockGroup = { id: 'e', name: 'Engraving', values: [] };
    expect(listCombinations([size, empty])?.map((c) => c.key)).toEqual(['s36', 's37']);
  });

  test('gives up past 500 combinations', () => {
    const big = (id: string): StockGroup => ({
      id,
      name: id,
      values: Array.from({ length: 30 }, (_, i) => ({ id: `${id}${i}`, label: String(i) })),
    });
    expect(listCombinations([big('a'), big('b')])).toBeNull();
  });
});

describe('resolveCombination', () => {
  test('one value of every attribute, in any order', () => {
    expect(resolveCombination([size, color], ['red', 's36'])).toEqual({
      ok: true,
      key: 'red|s36',
      optionValueIds: ['red', 's36'],
      label: 'Size: 36, Color: Red',
    });
  });

  test('names the attribute left out, or chosen twice', () => {
    expect(resolveCombination([size, color], ['s36'])).toEqual({
      ok: false,
      error: 'Choose a Color.',
    });
    expect(resolveCombination([size, color], ['s36', 's37', 'red'])).toEqual({
      ok: false,
      error: 'Choose only one Size.',
    });
  });

  test('a value that is not current is refused', () => {
    expect(resolveCombination([size], ['s99'])).toMatchObject({ ok: false });
  });

  test('without attributes the empty selection is the combination', () => {
    expect(resolveCombination([], [])).toMatchObject({ ok: true, key: '' });
  });
});

describe('describeCombination', () => {
  test('labels stored ids, marking values that are gone', () => {
    const values = new Map([['s36', { groupName: 'Size', label: '36' }]]);
    expect(describeCombination(values, ['s36', 'gone'])).toBe('Size: 36, removed value');
  });
});

describe('planStockCounts', () => {
  const plan = (item: StockItem, inputs: unknown[]) => planStockCounts(item, locations, inputs);

  test('normalises counts, deriving the key from the ids', () => {
    expect(
      plan(shoe, [{ locationId: 'shop', optionValueIds: ['s36', 'red'], quantityOnHand: '4' }]),
    ).toEqual({
      ok: true,
      counts: [
        {
          locationId: 'shop',
          locationName: 'Bole shop',
          combinationKey: 'red|s36',
          optionValueIds: ['red', 's36'],
          label: 'Size: 36, Color: Red',
          quantityOnHand: 4,
        },
      ],
    });
  });

  test('an item without attributes counts under the empty key', () => {
    const result = plan(plain, [{ locationId: 'hub', optionValueIds: [], quantityOnHand: 7 }]);
    expect(result).toMatchObject({ ok: true, counts: [{ combinationKey: '', quantityOnHand: 7 }] });
  });

  test('refuses incomplete combinations, naming the location', () => {
    expect(plan(shoe, [{ locationId: 'shop', optionValueIds: ['s36'] }])).toEqual({
      ok: false,
      error: 'Bole shop: Choose a Color.',
    });
  });

  test("refuses another merchant's location and unknown ones", () => {
    expect(plan(plain, [{ locationId: 'rival', optionValueIds: [] }])).toEqual({
      ok: false,
      error: 'Rival shop belongs to another merchant.',
    });
    expect(plan(plain, [{ locationId: 'gone', optionValueIds: [] }])).toMatchObject({ ok: false });
  });

  test('refuses a bad quantity and the same cell twice', () => {
    expect(
      plan(shoe, [{ locationId: 'shop', optionValueIds: ['s36', 'red'], quantityOnHand: -1 }]),
    ).toEqual({
      ok: false,
      error: 'Size: 36, Color: Red at Bole shop: quantity must be a whole number of 0 or more.',
    });
    expect(
      plan(shoe, [
        { locationId: 'shop', optionValueIds: ['s36', 'red'], quantityOnHand: 1 },
        { locationId: 'shop', optionValueIds: ['red', 's36'], quantityOnHand: 2 },
      ]),
    ).toEqual({ ok: false, error: 'Size: 36, Color: Red at Bole shop is listed twice.' });
  });
});

describe('allocateStock', () => {
  const levels = [
    { id: 'a', available: 2 },
    { id: 'b', available: 5 },
    { id: 'c', available: 0 },
  ];

  test('one location when one can supply the whole line: the fullest', () => {
    expect(allocateStock(levels, 2)).toEqual([{ id: 'b', quantity: 2 }]);
  });

  test('otherwise split, largest first', () => {
    expect(allocateStock(levels, 6)).toEqual([
      { id: 'b', quantity: 5 },
      { id: 'a', quantity: 1 },
    ]);
  });

  test('null when everything together is not enough', () => {
    expect(allocateStock(levels, 8)).toBeNull();
    expect(allocateStock([], 1)).toBeNull();
  });
});

describe('crossedLowStock', () => {
  test('only when available falls through the threshold', () => {
    expect(crossedLowStock(3, 4, 3)).toBe(true);
    expect(crossedLowStock(3, 3, 2)).toBe(false); // already low
    expect(crossedLowStock(3, 6, 5)).toBe(false);
    expect(crossedLowStock(null, 4, 0)).toBe(false);
  });
});
