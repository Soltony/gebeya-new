'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { StoreOrder } from '../types';
import { browserStorage } from './browser-storage';

/** Plenty for one browser's shoppers; the oldest are forgotten past it. */
const MAX_REMEMBERED = 200;

/**
 * The status each order had when the shopper last looked at it (its order
 * page, or placing it), in this browser only. An order that has moved on
 * since is news: Orders shows a badge until the shopper opens it.
 */
interface SeenOrders {
  /** Order id → the status the shopper last saw. */
  seen: Record<string, string>;
  /** False until the saved list has loaded (no badges before, so none flash). */
  ready: boolean;
  markSeen: (orderId: string, status: string) => void;
}

/** Set once the saved list has been read: changes are saved from then on. */
let seenLoaded = false;

export const useSeenOrders = create<SeenOrders>()(
  persist(
    (set) => ({
      seen: {},
      ready: false,
      markSeen: (orderId, status) =>
        set((s) => {
          if (s.seen[orderId] === status) return s;
          // Newest last, so the cap drops the orders looked at longest ago.
          const others = Object.entries(s.seen).filter(([id]) => id !== orderId);
          const kept = others.slice(Math.max(0, others.length - (MAX_REMEMBERED - 1)));
          return { seen: { ...Object.fromEntries(kept), [orderId]: status } };
        }),
    }),
    {
      name: 'gebeya.store.seen-orders',
      version: 1,
      storage: browserStorage(() => seenLoaded),
      partialize: (s) => ({ seen: s.seen }),
      // An order marked before the saved list loaded (a page opened directly) stays marked.
      merge: (saved, current) => ({
        ...current,
        seen: { ...(saved as Partial<SeenOrders> | undefined)?.seen, ...current.seen },
      }),
      skipHydration: true,
      onRehydrateStorage: () => () => {
        seenLoaded = true;
        useSeenOrders.setState({ ready: true });
      },
    },
  ),
);

const isClosed = (status: string) => status === 'DELIVERED' || status === 'CANCELLED';

/**
 * Whether the order has news for the shopper: still open and not yet seen in
 * its current status, or delivered/cancelled since they last looked. Orders
 * already closed when this browser first saw them are history, not news.
 */
export function hasNews(
  order: Pick<StoreOrder, 'id' | 'status'>,
  seen: Readonly<Record<string, string>>,
): boolean {
  const last = seen[order.id];
  if (isClosed(order.status)) return last !== undefined && last !== order.status;
  return last !== order.status;
}
