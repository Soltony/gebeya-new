'use client';

import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { CatalogItem } from '../types';
import { browserStorage } from './browser-storage';

const MAX_RECENT = 12;

/**
 * Conveniences remembered in this browser only: recently viewed items (a rail
 * on the home page) and the last phone number used, so returning customers
 * only have to enter the code. Non-sensitive: the phone is their own and the
 * session itself stays in the BFF's httpOnly cookie.
 */
interface BrowseMemory {
  recent: CatalogItem[];
  lastPhone: string;
  viewed: (item: CatalogItem) => void;
  rememberPhone: (phone: string) => void;
}

/** Set once the saved memory has been read: changes are saved from then on. */
let memoryLoaded = false;

export const useBrowseMemory = create<BrowseMemory>()(
  persist(
    (set) => ({
      recent: [],
      lastPhone: '',
      viewed: (item) =>
        set((s) => ({
          recent: [item, ...s.recent.filter((r) => r.id !== item.id)].slice(0, MAX_RECENT),
        })),
      rememberPhone: (lastPhone) => set({ lastPhone }),
    }),
    {
      name: 'gebeya.store.memory',
      version: 1,
      storage: browserStorage(() => memoryLoaded),
      skipHydration: true,
      onRehydrateStorage: () => () => {
        memoryLoaded = true;
      },
    },
  ),
);
