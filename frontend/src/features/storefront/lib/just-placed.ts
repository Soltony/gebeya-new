'use client';

import { useEffect, useState } from 'react';
import { create } from 'zustand';

/**
 * The orders checkout has just placed, so the page it leads to can say so
 * once. In memory only: a reload or a later visit shows the page as usual.
 */
interface JustPlaced {
  orderIds: string[];
  mark: (orderIds: string[]) => void;
  clear: () => void;
}

export const useJustPlaced = create<JustPlaced>()((set) => ({
  orderIds: [],
  mark: (orderIds) => set({ orderIds }),
  clear: () => set({ orderIds: [] }),
}));

/** The orders just placed, as the page opened: read once, then forgotten. */
export function useJustPlacedOnce(): string[] {
  const [orderIds] = useState(() => useJustPlaced.getState().orderIds);
  useEffect(() => {
    if (orderIds.length > 0) useJustPlaced.getState().clear();
  }, [orderIds]);
  return orderIds;
}
