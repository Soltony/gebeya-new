import { createJSONStorage } from 'zustand/middleware';

const attempt = <T>(work: () => T, fallback: T): T => {
  try {
    return work();
  } catch {
    // Storage blocked (private mode, site data disabled): the shop works without it.
    return fallback;
  }
};

/**
 * This browser's localStorage for the web shop's persisted stores. Writes are
 * ignored until `loaded()`: the persist middleware writes on every change, and
 * a change made before the stored state is read (a component's mount effect)
 * would otherwise replace the saved cart with the empty initial one.
 */
export function browserStorage(loaded: () => boolean) {
  return createJSONStorage(() => ({
    getItem: (name: string) => attempt(() => window.localStorage.getItem(name), null),
    setItem: (name: string, value: string) => {
      if (loaded()) attempt(() => window.localStorage.setItem(name, value), undefined);
    },
    removeItem: (name: string) => attempt(() => window.localStorage.removeItem(name), undefined),
  }));
}
