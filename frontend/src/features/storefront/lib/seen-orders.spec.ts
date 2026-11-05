// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { hasNews, useSeenOrders } from './seen-orders';

const KEY = 'gebeya.store.seen-orders';
const order = (status: string, id = 'o1') => ({ id, status });

describe('order news', () => {
  it('flags an open order until it is seen in its current status', () => {
    expect(hasNews(order('PENDING_MERCHANT_CONFIRMATION'), {})).toBe(true);
    expect(
      hasNews(order('PENDING_MERCHANT_CONFIRMATION'), { o1: 'PENDING_MERCHANT_CONFIRMATION' }),
    ).toBe(false);
    // The merchant confirmed it (and it can be paid): news again.
    expect(hasNews(order('ON_DELIVERY'), { o1: 'PENDING_MERCHANT_CONFIRMATION' })).toBe(true);
    expect(hasNews(order('ON_DELIVERY'), { o1: 'ON_DELIVERY' })).toBe(false);
  });

  it('flags a closed order only when it closed since the shopper last looked', () => {
    expect(hasNews(order('CANCELLED'), { o1: 'PENDING_MERCHANT_CONFIRMATION' })).toBe(true);
    expect(hasNews(order('DELIVERED'), { o1: 'ON_DELIVERY' })).toBe(true);
    expect(hasNews(order('CANCELLED'), { o1: 'CANCELLED' })).toBe(false);
    // Old history on a browser that never saw it is not news.
    expect(hasNews(order('DELIVERED'), {})).toBe(false);
  });
});

describe('seen orders list', () => {
  it('keeps marks made before it loads, then saves every change', async () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify({ state: { seen: { old: 'DELIVERED' } }, version: 1 }),
    );
    // The order page marks its order before the shell has loaded the list.
    useSeenOrders.getState().markSeen('o1', 'ON_DELIVERY');
    expect(useSeenOrders.getState().ready).toBe(false);

    await useSeenOrders.persist.rehydrate();
    expect(useSeenOrders.getState().ready).toBe(true);
    expect(useSeenOrders.getState().seen).toEqual({ old: 'DELIVERED', o1: 'ON_DELIVERY' });

    useSeenOrders.getState().markSeen('o1', 'DELIVERED');
    const stored = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as {
      state: Record<string, unknown>;
    };
    expect(stored.state).toEqual({ seen: { old: 'DELIVERED', o1: 'DELIVERED' } });
  });

  it('forgets the orders looked at longest ago past its cap', () => {
    useSeenOrders.setState({ seen: {} });
    for (let i = 0; i < 205; i++) useSeenOrders.getState().markSeen(`o${i}`, 'ON_DELIVERY');
    // Looking again moves an order to the newest end.
    useSeenOrders.getState().markSeen('o5', 'DELIVERED');
    const ids = Object.keys(useSeenOrders.getState().seen);
    expect(ids).toHaveLength(200);
    expect(ids).not.toContain('o4');
    expect(ids.at(-1)).toBe('o5');
  });
});
