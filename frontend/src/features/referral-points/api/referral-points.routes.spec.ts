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

const routes = await import('./referral-points.routes');
const { BORROWER_COOKIE, encodeBorrowerSession } =
  await import('@/features/gebeya-core/api/borrower-session');

const PHONE = '251922000002';

async function asBorrower() {
  const now = Date.now();
  bff.cookie(
    BORROWER_COOKIE,
    await encodeBorrowerSession(
      {
        borrowerId: PHONE,
        userId: null,
        accessToken: 'borrower-token',
        accessTokenExpiresAt: now + 600_000,
        refreshToken: 'borrower-refresh',
        refreshTokenExpiresAt: now + 3_600_000,
        backendSessionId: 'bs-1',
      },
      TEST_ENV.AUTH_SECRET,
    ),
  );
}

describe('referral program and points BFF routes', () => {
  beforeEach(() => {
    bff.reset();
    withCsrf();
  });

  it('forwards the staff screens with the staff session, query and body unchanged', async () => {
    await signedIn(['affiliates:read', 'affiliates:update', 'points:read', 'points:update']);
    bff.reply('GET /referrals/overview', { data: { affiliates: {} } });
    const res = await invoke(routes.referralOverview, {
      url: '/api/referrals/overview?from=2026-11-01&to=2026-11-05',
    });
    expect(res.status).toBe(200);
    expect(bff.calls[0]).toMatchObject({ method: 'GET', path: '/referrals/overview' });
    expect(bff.calls[0]?.accessToken).toBe('access-token');
    expect(String(bff.calls[0]?.query)).toContain('from=2026-11-01');

    const rules = { config: { enabled: true }, note: 'Launch' };
    await invoke(routes.referralRules, { method: 'PUT', url: '/api/referrals/rules', body: rules });
    expect(bff.calls[1]).toMatchObject({ method: 'PUT', path: '/referrals/rules', body: rules });

    await invoke(routes.referralAffiliateStatus, {
      method: 'POST',
      url: '/api/referrals/affiliates/aff%201/status',
      params: { id: 'aff 1' },
      body: { status: 'INACTIVE', reason: 'Misuse' },
    });
    expect(bff.calls[2]).toMatchObject({
      method: 'POST',
      path: '/referrals/affiliates/aff%201/status',
    });

    await invoke(routes.referredOrders, { url: '/api/referrals/orders?status=EARNED&page=2' });
    expect(bff.calls[3]).toMatchObject({ method: 'GET', path: '/referrals/orders' });

    await invoke(routes.pointsAdjustments, {
      method: 'POST',
      url: '/api/points/adjustments',
      body: { phone: '0911000001', points: 100, reason: 'Goodwill' },
    });
    expect(bff.calls[4]).toMatchObject({ method: 'POST', path: '/points/adjustments' });
  });

  it('keeps the staff screens behind a staff session', async () => {
    const res = await invoke(routes.pointsOverview, { url: '/api/points/overview' });
    expect(res.status).toBe(401);
    expect(bff.calls).toHaveLength(0);
  });

  it('forwards the Earn page and checkout calls with the borrower session only', async () => {
    let res = await invoke(routes.myPoints, { url: '/api/earn/points' });
    expect(res.status).toBe(401);

    await asBorrower();
    bff.reply('GET /points/me', { data: { availablePoints: 0 } });
    res = await invoke(routes.myPoints, { url: '/api/earn/points?page=1' });
    expect(res.status).toBe(200);
    expect(bff.calls[0]).toMatchObject({ method: 'GET', path: '/points/me' });
    expect(bff.calls[0]?.accessToken).toBe('borrower-token');

    await invoke(routes.validateReferralCode, {
      method: 'POST',
      url: '/api/earn/validate-code',
      body: { code: 'ALI123', paymentType: 'DIRECT' },
    });
    expect(bff.calls[1]).toMatchObject({
      method: 'POST',
      path: '/referrals/validate-code',
      body: { code: 'ALI123', paymentType: 'DIRECT' },
    });

    await invoke(routes.registerReferral, { method: 'POST', url: '/api/earn/referral/register' });
    expect(bff.calls[2]).toMatchObject({ method: 'POST', path: '/referrals/me/register' });

    await invoke(routes.myReferredOrders, { url: '/api/earn/referral/orders' });
    expect(bff.calls[3]).toMatchObject({ method: 'GET', path: '/referrals/me/orders' });
  });
});
