import { describe, expect, it, vi } from 'vitest';
import { gebeyaZone, isTelegramMiniApp } from './zones';

vi.mock('server-only', () => ({}));
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() },
}));
vi.mock('next/headers', async () => (await import('@/testing/bff')).nextHeadersModule());
vi.mock('@/infrastructure/config/env', async () => (await import('@/testing/bff')).envModule());
vi.mock('@/infrastructure/api/backend', async () =>
  (await import('@/testing/bff')).backendModule(),
);
vi.mock('next-intl/server', () => ({
  getRequestConfig: (factory: unknown) => factory,
  getLocale: () => Promise.resolve('en'),
  getTranslations: () => Promise.resolve((key: string) => key),
}));
vi.mock('@/features/auth/api/auth.config', () => ({
  signIn: vi.fn(() => Promise.resolve(undefined)),
  signOut: vi.fn(() => Promise.resolve(undefined)),
  auth: vi.fn(() => Promise.resolve(null)),
  handlers: { GET: vi.fn(), POST: vi.fn() },
}));

/**
 * proxy.ts decides which session a request needs from its URL (zones.ts);
 * each Gebeya route handler declares the session it reads. Every route file
 * under app/api must agree, or the proxy turns its callers away (or worse,
 * lets a staff-only URL through on a borrower cookie).
 */
const routeFiles = (
  import.meta as unknown as {
    glob: (pattern: string, options: { eager: true }) => Record<string, Record<string, unknown>>;
  }
).glob('../../../app/api/**/route.ts', { eager: true });

type Declared = 'borrower' | 'either' | 'shopper' | 'public' | 'session';
function declaredZone(handler: unknown): Declared {
  const h = handler as {
    gebeyaZone?: 'borrower' | 'either' | 'shopper';
    selfAuthenticated?: boolean;
  };
  if (h.selfAuthenticated) return 'public';
  return h.gebeyaZone ?? 'session';
}

const routes = Object.entries(routeFiles).flatMap(([file, exports]) => {
  const url = file
    .replace(/^.*\/app\/api/, '/api')
    .replace(/\/route\.ts$/, '')
    .replace(/\[\.\.\.[^\]]+\]/g, 'a/b')
    .replace(/\[[^\]]+\]/g, 'x');
  return Object.entries(exports)
    .filter(([, value]) => typeof value === 'function')
    .map(([method, handler]) => ({ name: `${method} ${url}`, url, zone: declaredZone(handler) }));
});

describe('Gebeya route zones', () => {
  it('found the route files', () => {
    expect(routes.length).toBeGreaterThan(150);
  });

  it.each(routes.filter((r) => r.zone === 'borrower'))(
    '$name (borrower session) is in the borrower zone',
    ({ url }) => {
      expect(gebeyaZone(url)).toBe('borrower');
    },
  );

  it.each(routes.filter((r) => r.zone === 'either'))(
    '$name (staff or borrower session) is in the shared zone',
    ({ url }) => {
      expect(gebeyaZone(url)).toBe('either');
    },
  );

  it.each(routes.filter((r) => r.zone === 'shopper'))(
    '$name (web shop) is in the web shop zone',
    ({ url }) => {
      expect(gebeyaZone(url)).toBe('shopper');
    },
  );

  it.each(routes.filter((r) => r.zone === 'public'))(
    '$name (self-authenticated) is public',
    ({ url }) => {
      expect(gebeyaZone(url)).toBe('public');
    },
  );

  it.each(routes.filter((r) => r.zone === 'session'))(
    '$name (staff or AppCore route) is outside the mini-app and web shop zones',
    ({ url }) => {
      expect(['borrower', 'either', 'shopper']).not.toContain(gebeyaZone(url));
    },
  );

  it('classifies the mini-app pages and the Telegram Mini App', () => {
    for (const page of ['/loan', '/dashboard', '/history/abc', '/apply/upload', '/bnpl/orders']) {
      expect(gebeyaZone(page), page).toBe('borrower');
    }
    expect(gebeyaZone('/loan/connect')).toBe('public');
    expect(gebeyaZone('/tg/orders/1')).toBe('public');
    expect(gebeyaZone('/pay/yagout/ref123')).toBe('public');
    expect(gebeyaZone('/pay/yagout/result')).toBe('public');
    expect(gebeyaZone('/pay')).toBeNull();
    expect(gebeyaZone('/store')).toBe('shopper');
    expect(gebeyaZone('/store/orders/1')).toBe('shopper');
    expect(gebeyaZone('/api/store/orders')).toBe('shopper');
    expect(gebeyaZone('/storefront')).toBeNull();
    expect(gebeyaZone('/api/shop')).toBe('borrower');
    expect(gebeyaZone('/admin/dashboard')).toBeNull();
    expect(gebeyaZone('/dashboards/crm')).toBeNull();
    expect(gebeyaZone('/api/applicationsX')).toBeNull();
    expect(isTelegramMiniApp('/tg')).toBe(true);
    expect(isTelegramMiniApp('/tgx')).toBe(false);
  });
});
