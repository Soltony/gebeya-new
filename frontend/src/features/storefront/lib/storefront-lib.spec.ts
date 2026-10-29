import { beforeEach, describe, expect, it } from 'vitest';
import {
  cartCount,
  groupByMerchant,
  lineKey,
  MAX_LINE_QUANTITY,
  useCart,
  type CartLine,
} from './cart-store';
import { discountPercent, formatPhone, groupLocalDigits, initials } from './format';

const shopA = { id: 'm-a', name: 'Abebe Electronics' };
const shopB = { id: 'm-b', name: 'Selam Fashion' };

const line = (overrides: Partial<Omit<CartLine, 'key'>> = {}): Omit<CartLine, 'key'> => ({
  itemId: 'i1',
  name: 'Phone',
  image: null,
  merchant: shopA,
  unitPrice: 100,
  options: [],
  quantity: 1,
  maxQuantity: null,
  ...overrides,
});

describe('web shop cart', () => {
  beforeEach(() => useCart.setState({ lines: [], drawerOpen: false, addedAt: 0 }));

  it('adds the same choice up, and keeps a different choice apart', () => {
    const { add } = useCart.getState();
    const red = [{ groupId: 'g1', groupName: 'Colour', valueId: 'red', label: 'Red' }];
    const blue = [{ groupId: 'g1', groupName: 'Colour', valueId: 'blue', label: 'Blue' }];
    add(line({ options: red }));
    add(line({ options: red, quantity: 2 }));
    add(line({ options: blue }));
    const { lines } = useCart.getState();
    expect(lines.map((l) => [l.key, l.quantity])).toEqual([
      [lineKey('i1', ['red']), 3],
      [lineKey('i1', ['blue']), 1],
    ]);
    expect(useCart.getState().addedAt).toBeGreaterThan(0);
  });

  it('never goes beyond the stock of the choice or the order limit', () => {
    const { add, setQuantity } = useCart.getState();
    add(line({ quantity: 4, maxQuantity: 3 }));
    expect(useCart.getState().lines[0]?.quantity).toBe(3);
    add(line({ itemId: 'i2', quantity: 500 }));
    expect(useCart.getState().lines[1]?.quantity).toBe(MAX_LINE_QUANTITY);
    setQuantity(lineKey('i2', []), 0);
    expect(useCart.getState().lines[1]?.quantity).toBe(1);
  });

  it('removes a line and can put it back', () => {
    const { add, remove, restore } = useCart.getState();
    add(line());
    const removed = remove(lineKey('i1', []));
    expect(useCart.getState().lines).toHaveLength(0);
    restore(removed!);
    restore(removed!);
    expect(useCart.getState().lines).toHaveLength(1);
  });

  it('groups the cart into one order per shop, with what the API takes', () => {
    const lines: CartLine[] = [
      { ...line({ quantity: 2 }), key: 'a' },
      { ...line({ itemId: 'i2', merchant: shopB, unitPrice: 50 }), key: 'b' },
      {
        ...line({
          itemId: 'i3',
          unitPrice: 10,
          options: [{ groupId: 'g', groupName: 'Size', valueId: 'v1', label: 'L' }],
        }),
        key: 'c',
      },
    ];
    const groups = groupByMerchant(lines);
    expect(groups.map((g) => g.merchant.id)).toEqual(['m-a', 'm-b']);
    expect(groups[0]?.request).toEqual({
      items: [
        { itemId: 'i1', quantity: 2, optionSelections: [] },
        { itemId: 'i3', quantity: 1, optionSelections: [{ optionValueId: 'v1' }] },
      ],
    });
    expect(groups[0]?.estimatedTotal).toBe(210);
    expect(cartCount(lines)).toBe(4);
  });
});

describe('web shop formatting', () => {
  it('writes Ethiopian mobile numbers the way people read them', () => {
    expect(formatPhone('251911223344')).toBe('+251 91 122 3344');
    expect(formatPhone('0711223344')).toBe('+251 71 122 3344');
    expect(formatPhone('12345')).toBe('12345');
  });

  it('groups the digits typed after +251, whatever spelling is pasted', () => {
    expect(groupLocalDigits('911223344')).toBe('91 122 3344');
    expect(groupLocalDigits('0911223344')).toBe('91 122 3344');
    expect(groupLocalDigits('+251 911-22-33-44')).toBe('91 122 3344');
    expect(groupLocalDigits('91')).toBe('91');
    expect(groupLocalDigits('9112233445566')).toBe('91 122 3344');
  });

  it('rounds discount badges and ignores non-discounts', () => {
    expect(discountPercent(200, 150)).toBe(25);
    expect(discountPercent(300, 200)).toBe(33);
    expect(discountPercent(100, null)).toBeNull();
    expect(discountPercent(100, 100)).toBeNull();
  });

  it('makes initials for shops without a logo', () => {
    expect(initials('Abebe Electronics')).toBe('AE');
    expect(initials('selam')).toBe('SE');
  });
});
