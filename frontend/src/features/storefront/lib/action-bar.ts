'use client';

import { useEffect } from 'react';
import { create } from 'zustand';

/** How many bottom action bars the current page shows (the phone tab bar steps aside for them). */
const useActionBars = create<{ count: number }>(() => ({ count: 0 }));

export const usePageHasActionBar = () => useActionBars((s) => s.count > 0);

/** Call while the page shows its own bottom bar on phones, when that depends on its data. */
export function useActionBar(active: boolean) {
  useEffect(() => {
    if (!active) return;
    useActionBars.setState((s) => ({ count: s.count + 1 }));
    return () => useActionBars.setState((s) => ({ count: s.count - 1 }));
  }, [active]);
}
