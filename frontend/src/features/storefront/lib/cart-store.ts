'use client';

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CartRequest } from '../types';
import { browserStorage } from './browser-storage';

/**
 * The web shop cart, kept in this browser so a guest can browse and fill it
 * freely; the phone is only verified at checkout. Prices here are estimates
 * for display — every total the customer agrees to comes from a server quote.
 */
export interface CartOption {
  groupId: string;
  groupName: string;
  valueId: string;
  label: string;
}

export interface CartLine {
  /** itemId plus the chosen option value ids: the same choice adds up, a different one is a new line. */
  key: string;
  itemId: string;
  name: string;
  image: string | null;
  merchant: { id: string; name: string };
  /** Estimated unit price (options and the best single-unit discount applied). */
  unitPrice: number;
  options: CartOption[];
  quantity: number;
  /** Units available for this choice when the item is tracked. */
  maxQuantity: number | null;
}

export const MAX_LINE_QUANTITY = 99;

export const lineKey = (itemId: string, optionValueIds: string[]): string =>
  [itemId, ...[...optionValueIds].sort()].join('|');

interface CartState {
  lines: CartLine[];
  drawerOpen: boolean;
  /** Bumped on every add, so the cart button can draw the eye. */
  addedAt: number;
  add: (line: Omit<CartLine, 'key'>) => void;
  setQuantity: (key: string, quantity: number) => void;
  remove: (key: string) => CartLine | undefined;
  restore: (line: CartLine) => void;
  removeMerchant: (merchantId: string) => void;
  setDrawerOpen: (open: boolean) => void;
}

const cap = (quantity: number, max: number | null) =>
  Math.max(1, Math.min(quantity, max ?? MAX_LINE_QUANTITY, MAX_LINE_QUANTITY));

/** Set once the saved cart has been read: changes are saved from then on. */
let cartLoaded = false;

export const useCart = create<CartState>()(
  persist(
    (set, get) => ({
      lines: [],
      drawerOpen: false,
      addedAt: 0,
      add: (line) => {
        const key = lineKey(
          line.itemId,
          line.options.map((o) => o.valueId),
        );
        set((s) => {
          const existing = s.lines.find((l) => l.key === key);
          const lines = existing
            ? s.lines.map((l) =>
                l.key === key
                  ? {
                      ...l,
                      ...line,
                      key,
                      quantity: cap(l.quantity + line.quantity, line.maxQuantity),
                    }
                  : l,
              )
            : [...s.lines, { ...line, key, quantity: cap(line.quantity, line.maxQuantity) }];
          return { lines, addedAt: Date.now() };
        });
      },
      setQuantity: (key, quantity) =>
        set((s) => ({
          lines: s.lines.map((l) =>
            l.key === key ? { ...l, quantity: cap(quantity, l.maxQuantity) } : l,
          ),
        })),
      remove: (key) => {
        const line = get().lines.find((l) => l.key === key);
        set((s) => ({ lines: s.lines.filter((l) => l.key !== key) }));
        return line;
      },
      restore: (line) =>
        set((s) => (s.lines.some((l) => l.key === line.key) ? s : { lines: [...s.lines, line] })),
      removeMerchant: (merchantId) =>
        set((s) => ({ lines: s.lines.filter((l) => l.merchant.id !== merchantId) })),
      setDrawerOpen: (drawerOpen) => set({ drawerOpen }),
    }),
    // skipHydration: the server render has no storage; the shell rehydrates after mount.
    {
      name: 'gebeya.store.cart',
      version: 1,
      storage: browserStorage(() => cartLoaded),
      partialize: (s) => ({ lines: s.lines }),
      skipHydration: true,
      onRehydrateStorage: () => () => {
        cartLoaded = true;
      },
    },
  ),
);

export interface MerchantGroup {
  merchant: { id: string; name: string };
  lines: CartLine[];
  /** What /api/store/quote and /api/store/orders take for this merchant. */
  request: CartRequest;
  estimatedTotal: number;
}

/** Orders are per merchant, so the cart is grouped (in the order shops were first added). */
export function groupByMerchant(lines: CartLine[]): MerchantGroup[] {
  const groups = new Map<string, MerchantGroup>();
  for (const line of lines) {
    let group = groups.get(line.merchant.id);
    if (!group) {
      group = { merchant: line.merchant, lines: [], request: { items: [] }, estimatedTotal: 0 };
      groups.set(line.merchant.id, group);
    }
    group.lines.push(line);
    group.request.items.push({
      itemId: line.itemId,
      quantity: line.quantity,
      optionSelections: line.options.map((o) => ({ optionValueId: o.valueId })),
    });
    group.estimatedTotal += line.unitPrice * line.quantity;
  }
  return [...groups.values()];
}

export const cartCount = (lines: CartLine[]): number =>
  lines.reduce((sum, l) => sum + l.quantity, 0);

/**
 * Loads the cart and browsing memory from this browser's storage (after the
 * first render, so it matches the server's). Without usable storage (server
 * render, storage blocked) the persist middleware has no `persist` API.
 */
export function rehydrateStores(stores: Array<{ persist?: { rehydrate: () => unknown } }>) {
  for (const store of stores) void store.persist?.rehydrate();
}

/** False until the cart has loaded from storage (so cart pages don't flash "empty"). */
export function useCartHydrated(): boolean {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => {
    const persist = useCart.persist as typeof useCart.persist | undefined;
    // No storage in this browser: there is nothing to wait for.
    if (!persist) return setHydrated(true);
    setHydrated(persist.hasHydrated());
    return persist.onFinishHydration(() => setHydrated(true));
  }, []);
  return hydrated;
}
