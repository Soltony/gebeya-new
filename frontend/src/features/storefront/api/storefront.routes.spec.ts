import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bff, invoke, signedIn, TEST_ENV, withCsrf } from '@/testing/bff';

vi.mock('server-only', () => ({}));
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() },
}));
vi.mock('next/headers', async () => (await import('@/testing/bff')).nextHeadersModule());
vi.mock('@/infrastructure/config/env', async () => (await import('@/testing/bff')).envModule());
vi.mock('@/infrastructure/api/backend', async () =>
  (await import('@/testing/bff')).backendModule(),
);

const routes = await import('./storefront.routes');
const { SHOPPER_COOKIE, decodeShopperSession, encodeShopperSession } =
  await import('./shopper-session');

const PHONE = '251911223344';

function tokens() {
  const now = Date.now();
  return {
    accessToken: 'shopper-access',
    accessTokenExpiresAt: new Date(now + 600_000).toISOString(),
    refreshToken: 'shopper-refresh',
    refreshTokenExpiresAt: new Date(now + 3_600_000).toISOString(),
    sessionId: 'ss-1',
    idleTimeoutSeconds: 900,
  };
}

async function asShopper() {
  const now = Date.now();
  bff.cookie(
    SHOPPER_COOKIE,
    await encodeShopperSession(
      {
        phone: PHONE,
        accessToken: 'shopper-token',
        accessTokenExpiresAt: now + 600_000,
        refreshToken: 'shopper-refresh',
        refreshTokenExpiresAt: now + 3_600_000,
        backendSessionId: 'ss-1',
      },
      TEST_ENV.AUTH_SECRET,
    ),
  );
}

describe('web shop BFF routes', () => {
  beforeEach(() => {
    bff.reset();
    withCsrf();
  });

  it('browses and prices without any session, on the service identity', async () => {
    bff.reply('GET /storefront/catalog', { data: { items: [], categories: [], merchants: [] } });
    const { status } = await invoke(routes.catalog, { url: '/api/store/catalog?search=tv' });
    expect(status).toBe(200);
    expect(bff.calls[0]).toMatchObject({ method: 'GET', path: '/storefront/catalog' });
    expect(bff.calls[0]?.accessToken).toBeUndefined();
    expect(String(bff.calls[0]?.query)).toContain('search=tv');

    const cart = { items: [{ itemId: 'i1', quantity: 2, optionSelections: [] }] };
    await invoke(routes.quote, { method: 'POST', url: '/api/store/quote', body: cart });
    expect(bff.calls[1]).toMatchObject({
      method: 'POST',
      path: '/storefront/orders/quote',
      body: cart,
    });
  });

  it('keeps orders behind the shopper session (a staff session is not one)', async () => {
    let res = await invoke(routes.orders, { url: '/api/store/orders' });
    expect(res.status).toBe(401);
    expect(res.json?.error?.code).toBe('UNAUTHENTICATED');

    await signedIn(['*']);
    res = await invoke(routes.orders, { url: '/api/store/orders' });
    expect(res.status).toBe(401);
    expect(bff.calls).toHaveLength(0);

    await asShopper();
    res = await invoke(routes.order, { url: '/api/store/orders/o1', params: { id: 'o 1' } });
    expect(res.status).toBe(200);
    expect(bff.calls[0]).toMatchObject({
      path: '/storefront/orders/o%201',
      accessToken: 'shopper-token',
    });
  });

  it('starts the shopper session when the code is right, and never hands the browser a token', async () => {
    bff.reply('POST /shopper-auth/verify', { data: { phone: PHONE, tokens: tokens() } });
    const { status, json } = await invoke(routes.verifyCode, {
      method: 'POST',
      url: '/api/store/auth/verify',
      body: { phone: '0911223344', code: '123456' },
    });
    expect(status).toBe(200);
    expect(json?.data).toEqual({ phone: PHONE });
    expect(JSON.stringify(json)).not.toContain('shopper-access');
    expect(bff.calls[0]?.body).toEqual({ phone: '0911223344', code: '123456' });

    const cookie = bff.setCookies.find((c) => c.name === SHOPPER_COOKIE);
    const session = await decodeShopperSession(cookie?.value, TEST_ENV.AUTH_SECRET);
    expect(session).toMatchObject({
      phone: PHONE,
      accessToken: 'shopper-access',
      backendSessionId: 'ss-1',
    });
  });

  it('refuses malformed sign-in requests before reaching the backend', async () => {
    const { status } = await invoke(routes.requestCode, {
      method: 'POST',
      url: '/api/store/auth/code',
      body: { phone: '1' },
    });
    expect(status).toBe(400);
    expect(bff.calls).toHaveLength(0);
  });

  it('passes the backend’s refusal of a wrong code through with its details', async () => {
    bff.reply(
      'POST /shopper-auth/verify',
      bff.error(400, 'BAD_REQUEST', [{ field: 'code', message: 'wrong' }]),
    );
    const { status, json } = await invoke(routes.verifyCode, {
      method: 'POST',
      url: '/api/store/auth/verify',
      body: { phone: PHONE, code: '000000' },
    });
    expect(status).toBe(400);
    expect(json?.error?.code).toBe('BAD_REQUEST');
    expect(bff.setCookies).toHaveLength(0);
  });

  it('tells the page who is shopping, and signs out', async () => {
    let res = await invoke(routes.session, { url: '/api/store/auth/session' });
    expect(res.json?.data).toEqual({ phone: null });

    await asShopper();
    res = await invoke(routes.session, { url: '/api/store/auth/session' });
    expect(res.json?.data).toEqual({ phone: PHONE });

    res = await invoke(routes.signOut, { method: 'DELETE', url: '/api/store/auth/session' });
    expect(res.status).toBe(200);
    expect(bff.calls[0]).toMatchObject({
      method: 'POST',
      path: '/shopper-auth/logout',
      accessToken: 'shopper-token',
    });
    res = await invoke(routes.session, { url: '/api/store/auth/session' });
    expect(res.json?.data).toEqual({ phone: null });
  });

  it('refuses a forged state change', async () => {
    await asShopper();
    bff.header('x-csrf-token', 'forged');
    const { status } = await invoke(routes.orders, {
      method: 'POST',
      url: '/api/store/orders',
      body: { items: [] },
    });
    expect(status).toBe(403);
    expect(bff.calls).toHaveLength(0);
  });
});
