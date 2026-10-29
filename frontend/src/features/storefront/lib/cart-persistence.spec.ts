// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { lineKey, useCart } from './cart-store';

const KEY = 'gebeya.store.cart';
const saved = {
  key: lineKey('i1', []),
  itemId: 'i1',
  name: 'Phone',
  image: null,
  merchant: { id: 'm1', name: 'Shop' },
  unitPrice: 100,
  options: [],
  quantity: 2,
  maxQuantity: null,
};
const stored = () =>
  JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as {
    state: { lines: unknown[] };
  };

describe('saved cart', () => {
  it('survives a page load: changes made before it is read never overwrite it', async () => {
    window.localStorage.setItem(KEY, JSON.stringify({ state: { lines: [saved] }, version: 1 }));

    // A component's mount effect changes the store before the shell loads the cart.
    useCart.getState().setDrawerOpen(false);
    expect(stored().state.lines).toHaveLength(1);

    await useCart.persist.rehydrate();
    expect(useCart.getState().lines).toEqual([saved]);

    // From then on, changes are saved.
    useCart.getState().setQuantity(saved.key, 3);
    expect(stored().state.lines).toEqual([{ ...saved, quantity: 3 }]);
    expect(stored().state).not.toHaveProperty('drawerOpen');
  });
});
