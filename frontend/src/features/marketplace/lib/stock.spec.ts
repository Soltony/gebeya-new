import { describe, expect, test } from 'vitest';
import { translator } from '@/testing/i18n';

const t = translator('marketplace.stock');
import {
  availableForSelection,
  combinationKeyOf,
  listCombinations,
  signed,
  stockNotice,
} from './stock';

const size = {
  id: 'size',
  name: 'Size',
  values: [
    { id: 's36', label: '36' },
    { id: 's37', label: '37' },
  ],
};
const color = { id: 'color', name: 'Color', values: [{ id: 'red', label: 'Red' }] };

describe('combinations', () => {
  test('keys sort the ids, as the backend stores them', () => {
    expect(combinationKeyOf(['s36', 'red', 's36'])).toBe('red|s36');
    expect(combinationKeyOf([])).toBe('');
  });

  test('every combination in attribute order; one empty combination without attributes', () => {
    expect(listCombinations([size, color])).toEqual([
      {
        key: 'red|s36',
        optionValueIds: ['red', 's36'],
        label: 'Size: 36, Color: Red',
        values: ['36', 'Red'],
      },
      {
        key: 'red|s37',
        optionValueIds: ['red', 's37'],
        label: 'Size: 37, Color: Red',
        values: ['37', 'Red'],
      },
    ]);
    expect(listCombinations([])).toEqual([{ key: '', optionValueIds: [], label: '', values: [] }]);
  });
});

describe('shop availability', () => {
  const stock = { available: { 'red|s36': 3, s37: 0 } };

  test('untracked items have no figure', () => {
    expect(availableForSelection(null, ['s36'])).toBeNull();
    expect(stockNotice(null, t)).toBeNull();
  });

  test('a combination that is absent has none', () => {
    expect(availableForSelection(stock, ['s36', 'red'])).toBe(3);
    expect(availableForSelection(stock, ['s99'])).toBe(0);
  });

  test('says out of stock, and few left from 5 down', () => {
    expect(stockNotice(0, t)).toBe('Out of stock');
    expect(stockNotice(3, t)).toBe('Only 3 left');
    expect(stockNotice(12, t)).toBeNull();
  });

  test('signed changes', () => {
    expect([signed(3), signed(-2), signed(0)]).toEqual(['+3', '-2', '']);
  });
});
