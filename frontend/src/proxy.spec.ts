import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SESSION_COOKIE } from '@/features/auth/api/session-cookie';
import type { AppCoreSessionData } from '@/features/auth/api/session-data';
import { appConfig } from '@/infrastructure/config/app.config';
import { CSRF_COOKIE, CSRF_FORWARD_HEADER, issueCsrfToken } from '@/infrastructure/security/csrf';

const CSRF_SECRET = 'c'.repeat(48);

const session = vi.hoisted(() => ({
  token: null as { appcore?: unknown } | null,
  state: 'active' as 'active' | 'idle' | 'expired',
  needsRefresh: false,
  refresh: vi.fn(),
  rateAllowed: true,
}));

vi.mock('@/infrastructure/config/env', () => ({
  env: () => ({ AUTH_SECRET: 'a'.repeat(48), CSRF_SECRET: 'c'.repeat(48) }),
}));
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));
vi.mock('@/infrastructure/security/rate-limit', () => ({
  rateLimit: () => ({ allowed: session.rateAllowed, remaining: 0, retryAfterSeconds: 42 }),
}));
vi.mock('@/features/auth/api/session-cookie', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  decodeSession: vi.fn(async () => session.token),
  encodeSession: vi.fn(async () => 'x'.repeat(5000)),
}));
vi.mock('@/features/auth/api/session-data', () => ({
  sessionState: () => session.state,
}));
vi.mock('@/features/auth/api/session-refresh', () => ({
  needsRefresh: () => session.needsRefresh,
  refreshSession: session.refresh,
}));
// The mini-app bypass asks the backend for a DEV_BORROWER_ID session.
const devConnect = vi.hoisted(() => vi.fn());
vi.mock('@/infrastructure/api/backend', () => ({
  backend: () => ({ post: devConnect }),
}));

const { proxy, config } = await import('./proxy');

const data = (permissions: string[] = []) =>
  ({ user: { id: 'u-1', permissions, roles: [] } }) as unknown as AppCoreSessionData;

function request(
  path: string,
  {
    method = 'GET',
    cookies = {},
    headers = {},
  }: { method?: string; cookies?: Record<string, string>; headers?: Record<string, string> } = {},
) {
  const cookie = Object.entries(cookies)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
  return new NextRequest(new URL(path, 'http://localhost:3000'), {
    method,
    headers: { ...headers, ...(cookie ? { cookie } : {}) },
  });
}

const signedIn = { [SESSION_COOKIE]: 'jwt' };

describe('proxy', () => {
  beforeEach(() => {
    session.token = null;
    session.state = 'active';
    session.needsRefresh = false;
    session.rateAllowed = true;
    session.refresh.mockReset();
  });

  it('matches every path except static assets', () => {
    expect(config.matcher).toHaveLength(1);
  });

  it('rate-limits sign-in attempts per client', async () => {
    session.rateAllowed = false;
    const res = await proxy(
      request('/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': '1.2.3.4, 10.0.0.1' },
      }),
    );
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('42');
    expect((await res.json()).error.code).toBe('RATE_LIMITED');

    // GETs and other paths are not limited.
    expect((await proxy(request('/api/auth/login'))).status).not.toBe(429);
  });

  it('lets sign-in attempts through while under the limit, and keeps a valid correlation id', async () => {
    const res = await proxy(
      request('/api/auth/login', {
        method: 'POST',
        headers: { 'x-real-ip': '1.2.3.4', 'x-correlation-id': 'req-12345678' },
      }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get('x-correlation-id')).toBe('req-12345678');
    expect(res.headers.get('content-security-policy')).toContain('nonce-');
    expect(res.cookies.get(CSRF_COOKIE)).toMatchObject({ httpOnly: true });
  });

  it('replaces a malformed correlation id', async () => {
    const res = await proxy(request('/login', { headers: { 'x-correlation-id': 'bad id!' } }));
    expect(res.headers.get('x-correlation-id')).not.toBe('bad id!');
  });

  /** What the route handlers receive in a forwarded request header. */
  const forwarded = (res: Response, name: string) =>
    res.headers.get(`x-middleware-request-${name}`);

  it('keeps the CSRF token in an httpOnly cookie and hands it to the route handlers', async () => {
    const res = await proxy(
      request('/login', { headers: { [CSRF_FORWARD_HEADER]: 'planted.by-the-browser' } }),
    );
    const cookie = res.cookies.get(CSRF_COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'strict', path: '/' });
    expect(forwarded(res, CSRF_FORWARD_HEADER)).toBe(cookie!.value);
  });

  it('keeps a valid CSRF cookie', async () => {
    const token = issueCsrfToken(CSRF_SECRET);
    const res = await proxy(request('/login', { cookies: { [CSRF_COOKIE]: token } }));
    expect(res.cookies.get(CSRF_COOKIE)).toBeUndefined();
    expect(forwarded(res, CSRF_FORWARD_HEADER)).toBe(token);
  });

  it('replaces a CSRF cookie that is not ours', async () => {
    const res = await proxy(request('/login', { cookies: { [CSRF_COOKIE]: 'planted.value' } }));
    const cookie = res.cookies.get(CSRF_COOKIE);
    expect(cookie?.value).toBeTruthy();
    expect(cookie?.value).not.toBe('planted.value');
    expect(forwarded(res, CSRF_FORWARD_HEADER)).toBe(cookie!.value);
  });

  it('sends anonymous page requests to sign-in, and API calls get 401', async () => {
    let res = await proxy(request('/users?page=2'));
    expect(res.status).toBe(307);
    const url = new URL(res.headers.get('location')!);
    expect(url.pathname).toBe('/login');
    expect(url.searchParams.get('callbackUrl')).toBe('/users?page=2');

    res = await proxy(request('/api/users'));
    expect(res.status).toBe(401);
    expect((await res.json()).error.code).toBe('UNAUTHENTICATED');

    // The root is the web shop's front door for visitors without a staff session.
    res = await proxy(request('/'));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/store');
  });

  it('ends idle and expired sessions and removes their cookies', async () => {
    session.token = { appcore: data() };
    session.state = 'idle';
    let res = await proxy(request('/users', { cookies: signedIn }));
    expect(new URL(res.headers.get('location')!).searchParams.get('reason')).toBe('idle');
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);

    session.state = 'expired';
    res = await proxy(request('/api/users', { cookies: signedIn }));
    expect((await res.json()).error.code).toBe('AUTH_SESSION_EXPIRED');

    // On a public page the ended session is cleared and the page served.
    res = await proxy(request('/login', { cookies: signedIn }));
    expect(res.status).toBe(200);
    expect(res.headers.get('set-cookie')).toContain(`${SESSION_COOKIE}=;`);
  });

  it('sends signed-in users home from sign-in and the root', async () => {
    session.token = { appcore: data(['users:read']) };
    for (const path of ['/login', '/']) {
      const res = await proxy(request(path, { cookies: signedIn }));
      expect(new URL(res.headers.get('location')!).pathname).toBe(appConfig.app.homePath);
    }
  });

  it('forbids pages the navigation reserves for a permission', async () => {
    session.token = { appcore: data([]) };
    let res = await proxy(request('/users/123', { cookies: signedIn }));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/forbidden');

    session.token = { appcore: data(['users:read']) };
    res = await proxy(request('/users/123', { cookies: signedIn }));
    expect(res.status).toBe(200);
    // Pages without a navigation entry need no permission; API calls are left to the backend.
    expect((await proxy(request('/profile', { cookies: signedIn }))).status).toBe(200);
    session.token = { appcore: data([]) };
    expect((await proxy(request('/api/users', { cookies: signedIn }))).status).toBe(200);
  });

  it('refreshes a session about to expire and forwards the new cookie chunks', async () => {
    session.token = { appcore: data(['users:read']) };
    session.needsRefresh = true;
    session.refresh.mockResolvedValue(data(['users:read']));
    const res = await proxy(
      request('/users', {
        cookies: {
          [`${SESSION_COOKIE}.0`]: 'old',
          [`${SESSION_COOKIE}.1`]: 'old',
          [`${SESSION_COOKIE}.2`]: 'old',
          theme: 'dark',
        },
        headers: { 'user-agent': 'vitest' },
      }),
    );
    expect(res.status).toBe(200);
    expect(session.refresh).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userAgent: 'vitest' }),
    );
    const setCookie = res.headers.get('set-cookie')!;
    expect(setCookie).toContain(`${SESSION_COOKIE}.0=xxx`);
    expect(setCookie).toContain(`${SESSION_COOKIE}.1=xxx`);
    // The stale third chunk is removed.
    expect(setCookie).toContain(`${SESSION_COOKIE}.2=;`);
    expect(res.headers.get('x-middleware-request-cookie') ?? '').toContain('theme=dark');
  });

  it('ends the session when the refresh token is rejected, and keeps it on transient failures', async () => {
    session.token = { appcore: data() };
    session.needsRefresh = true;
    session.refresh.mockResolvedValue(null);
    let res = await proxy(request('/profile', { cookies: signedIn }));
    expect(new URL(res.headers.get('location')!).searchParams.get('reason')).toBe('expired');

    session.refresh.mockRejectedValue(new Error('backend down'));
    res = await proxy(request('/profile', { cookies: signedIn }));
    expect(res.status).toBe(200);
  });
});

describe('proxy — Gebeya zones', () => {
  beforeEach(() => {
    session.token = null;
    session.state = 'active';
    session.needsRefresh = false;
    session.rateAllowed = true;
  });

  const borrowerCookie = async () => {
    const { BORROWER_COOKIE, encodeBorrowerSession } =
      await import('@/features/gebeya-core/api/borrower-session');
    const now = Date.now();
    const value = await encodeBorrowerSession(
      {
        borrowerId: '251900000001',
        userId: null,
        accessToken: 'borrower-access',
        accessTokenExpiresAt: now + 3_600_000,
        refreshToken: 'borrower-refresh',
        refreshTokenExpiresAt: now + 7_200_000,
        backendSessionId: 'bs-1',
      },
      'a'.repeat(48),
    );
    return { [BORROWER_COOKIE]: value };
  };

  it('sends mini-app pages without a borrower session to connect; their API calls get 401', async () => {
    let res = await proxy(request('/dashboard?borrowerId=251900000001'));
    expect(res.status).toBe(307);
    expect(new URL(res.headers.get('location')!).pathname).toBe('/loan/connect');

    res = await proxy(request('/api/phone-accounts?phoneNumber=251900000001'));
    expect(res.status).toBe(401);
    expect((await res.json()).error.message).toBe('Not authenticated');

    // A staff session is not a borrower session.
    session.token = { appcore: data(['*']) };
    res = await proxy(request('/history', { cookies: signedIn }));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/loan/connect');
  });

  it('lets the borrower session into the mini app only', async () => {
    const cookies = await borrowerCookie();
    let res = await proxy(request('/dashboard?borrowerId=251900000001', { cookies }));
    expect(res.status).toBe(200);

    res = await proxy(request('/admin/dashboard', { cookies }));
    expect(new URL(res.headers.get('location')!).pathname).toBe('/login');
    res = await proxy(request('/api/merchants', { cookies }));
    expect(res.status).toBe(401);
  });

  describe('ALLOW_MINIAPP_BYPASS', () => {
    beforeEach(() => {
      vi.stubEnv('ALLOW_MINIAPP_BYPASS', 'true');
      devConnect.mockReset();
    });
    afterEach(() => vi.unstubAllEnvs());

    it('opens the mini app with the session the backend grants, whatever NODE_ENV', async () => {
      vi.stubEnv('NODE_ENV', 'production'); // `next start` locally: the backend decides
      const now = Date.now();
      devConnect.mockResolvedValue({
        data: {
          borrowerId: '251949385646',
          userId: null,
          legacy: true,
          tokens: {
            accessToken: 'dev-access',
            accessTokenExpiresAt: new Date(now + 3_600_000).toISOString(),
            refreshToken: 'dev-refresh',
            refreshTokenExpiresAt: new Date(now + 7_200_000).toISOString(),
            sessionId: 'bs-dev',
          },
        },
      });
      const { BORROWER_COOKIE } = await import('@/features/gebeya-core/api/borrower-session');

      const res = await proxy(request('/loan'));
      expect(res.status).toBe(200);
      expect(devConnect).toHaveBeenCalledWith('/borrower-auth/dev-connect', undefined, {
        meta: expect.any(Object),
      });
      expect(res.cookies.get(BORROWER_COOKIE)?.value).toBeTruthy();
    });

    it('sends pages to connect, marked refused, when the backend refuses (asked once a minute)', async () => {
      devConnect.mockRejectedValue(new Error('403 Mini-app bypass is disabled'));

      let res = await proxy(request('/loan'));
      expect(res.status).toBe(307);
      const location = new URL(res.headers.get('location')!);
      expect(location.pathname).toBe('/loan/connect');
      expect(location.searchParams.get('bypass')).toBe('refused');

      res = await proxy(request('/api/phone-accounts?phoneNumber=251949385646'));
      expect(res.status).toBe(401);
      expect(devConnect).toHaveBeenCalledTimes(1);
    });
  });

  it('accepts either session on the shared shop item URL', async () => {
    expect((await proxy(request('/api/shop/i1'))).status).toBe(401);
    expect((await proxy(request('/api/shop/i1', { cookies: await borrowerCookie() }))).status).toBe(
      200,
    );
    session.token = { appcore: data(['merchants:read']) };
    expect((await proxy(request('/api/shop/i1', { cookies: signedIn }))).status).toBe(200);
  });

  it('serves the Telegram Mini App and the integration callbacks without a session', async () => {
    let res = await proxy(request('/tg/orders'));
    expect(res.status).toBe(200);
    expect(res.headers.get('content-security-policy')).toContain(
      "frame-ancestors 'self' https://web.telegram.org",
    );
    for (const path of [
      '/api/payment-callback',
      '/api/telegram/webhook',
      '/api/cbs/notifications/credit',
      '/api/nib-push/callback',
      '/api/tg/orders',
      '/api/auth/connect',
    ]) {
      res = await proxy(request(path, { method: 'POST' }));
      expect(res.status, path).toBe(200);
    }
    res = await proxy(request('/api/ussd/borrowers?phone=1'));
    expect(res.status).toBe(200);

    // Everything else stays unframable.
    res = await proxy(request('/login'));
    expect(res.headers.get('content-security-policy')).toContain("frame-ancestors 'none'");
  });

  it('lets only the YagoutPay hand-off pages post forms to YagoutPay, without a session', async () => {
    for (const path of ['/pay/yagout/refabc123xyz', '/pay/yagout/result']) {
      const res = await proxy(request(path));
      expect(res.status, path).toBe(200);
      expect(res.headers.get('content-security-policy')).toContain(
        "form-action 'self' https://checkout.yagoutpay.com https://uatcheckout.yagoutpay.com;",
      );
    }
    for (const path of ['/login', '/store/orders/1', '/tg/orders']) {
      const res = await proxy(request(path));
      expect(res.headers.get('content-security-policy'), path).toContain("form-action 'self';");
    }
  });

  it('takes the return from YagoutPay without a session or CSRF token', async () => {
    const res = await proxy(request('/api/payments/yagout/return/success', { method: 'POST' }));
    expect(res.status).toBe(200);
  });
});
