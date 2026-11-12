'use client';

import { useSyncExternalStore } from 'react';

/** Below Tailwind's `sm` breakpoint. */
const PHONE_QUERY = '(max-width: 639px)';

/** Whether the screen is phone-sized (false while rendering on the server). */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(PHONE_QUERY);
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
}
