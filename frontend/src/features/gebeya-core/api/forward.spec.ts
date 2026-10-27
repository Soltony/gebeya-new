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

const { staffForward, borrowerForward, sessionForward, telegramForward } =
  await import('./forward');
const { relayRoute } = await import('./relay');
const { BORROWER_COOKIE, encodeBorrowerSession, decodeBorrowerSession } =
  await import('./borrower-session');
const { districts } = await import('@/features/organization/api/organization.routes');
const { branchesBulk } = await import('@/features/organization/api/organization.routes');
const { decide } = await import('@/features/change-requests/api/change-requests.routes');
const { connect } = await import('./borrower-auth.routes');

async function asBorrower(borrowerId = '251900000001') {
  const now = Date.now();
  bff.cookie(
    BORROWER_COOKIE,
    await encodeBorrowerSession(
      {
        borrowerId,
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
  withCsrf();
}

describe('Gebeya BFF forwarding', () => {
  beforeEach(() => bff.reset());

  it('forwards the method, query and body unchanged, with the staff token', async () => {
    await signedIn(['*']);
    bff.reply('POST /merchants', { data: { id: 'm1' }, status: 201 });
    const route = staffForward('/merchants');
    const { status, json } = await invoke(route, {
      method: 'POST',
      url: '/api/merchants?draft=1',
      body: { name: 'Shop' },
    });
    expect(status).toBe(201);
    expect(json?.data).toEqual({ id: 'm1' });
    const call = bff.calls[0]!;
    expect(call).toMatchObject({ method: 'POST', path: '/merchants', body: { name: 'Shop' } });
    expect(String(call.query)).toBe('draft=1');
    expect(call.accessToken).toBe('access-token');
  });

  it('streams a file answer as the file', async () => {
    await signedIn(['*']);
    bff.reply('GET /borrowers/export', {
      data: {
        filename: 'borrower_data.xlsx',
        contentType: 'application/vnd.ms-excel',
        content: Buffer.from('xlsx').toString('base64'),
        size: 4,
      },
    });
    const { res } = await invoke(staffForward('/borrowers/export'), {
      url: '/api/borrowers/export',
    });
    expect(res.headers.get('content-type')).toBe('application/vnd.ms-excel');
    expect(res.headers.get('content-disposition')).toContain('borrower_data.xlsx');
    expect(await res.text()).toBe('xlsx');
  });

  it('moves the record id from the body (PUT) or ?id= (DELETE) into the path', async () => {
    await signedIn(['*']);
    await invoke(districts, {
      method: 'PUT',
      url: '/api/districts',
      body: { id: 'd1', name: 'A' },
    });
    await invoke(districts, { method: 'DELETE', url: '/api/districts?id=d2' });
    expect(bff.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'PUT /districts/d1',
      'DELETE /districts/d2',
    ]);
    expect(String(bff.calls[1]!.query)).toBe('');
    const missing = await invoke(districts, { method: 'DELETE', url: '/api/districts' });
    expect(missing.status).toBe(400);
    expect(missing.json?.error?.message).toBe('ID is required');
  });

  it('sends a decision to the change in the path (Gebeya POST /api/approvals)', async () => {
    await signedIn(['*']);
    await invoke(decide, {
      method: 'POST',
      url: '/api/change-requests/decision',
      body: { changeId: 'c1', approved: false, rejectionReason: 'No' },
    });
    expect(bff.calls[0]).toMatchObject({
      method: 'POST',
      path: '/change-requests/c1/decision',
      body: { approved: false, rejectionReason: 'No' },
    });
  });

  it('reads a multipart upload into the backend’s base64 form', async () => {
    await signedIn(['*']);
    const form = new FormData();
    form.append('districtId', 'd1');
    form.append('file', new File(['branches'], 'branches.xlsx', { type: 'application/xlsx' }));
    const req = new Request('http://localhost:3000/api/districts/branches/bulk', {
      method: 'POST',
      body: form,
    });
    const res = await branchesBulk(req, { params: Promise.resolve({}) });
    expect(res.status).toBe(200);
    expect(bff.calls[0]).toMatchObject({
      path: '/districts/branches/bulk',
      body: {
        districtId: 'd1',
        fileName: 'branches.xlsx',
        fileBase64: Buffer.from('branches').toString('base64'),
      },
    });
  });

  it('serves mini-app routes to the borrower session only', async () => {
    const route = borrowerForward('/borrower/phone-accounts');
    let r = await invoke(route, { url: '/api/phone-accounts' });
    expect(r.status).toBe(401);
    await signedIn(['*']); // a staff session is not a borrower session
    r = await invoke(route, { url: '/api/phone-accounts' });
    expect(r.status).toBe(401);
    bff.reset();
    await asBorrower();
    r = await invoke(route, { url: '/api/phone-accounts?phoneNumber=2519' });
    expect(r.status).toBe(200);
    expect(bff.calls[0]?.accessToken).toBe('borrower-token');
  });

  it('sends a shared URL where the session belongs', async () => {
    const route = sessionForward<{ id: string }>({
      staff: ({ params }) => `/merchants/items/${params.id}/catalog`,
      borrower: ({ params }) => `/shop/${params.id}`,
    });
    await asBorrower();
    await invoke(route, { url: '/api/shop/i1', params: { id: 'i1' } });
    await signedIn(['*']);
    await invoke(route, { url: '/api/shop/i1', params: { id: 'i1' } });
    expect(bff.calls.map((c) => c.path)).toEqual(['/shop/i1', '/merchants/items/i1/catalog']);
  });

  it('passes Telegram initData through and needs no session or CSRF token', async () => {
    const route = telegramForward('/tg/orders');
    const { status } = await invoke(route, {
      method: 'POST',
      url: '/api/tg/orders',
      body: { itemId: 'i1' },
      headers: { 'x-telegram-init-data': 'query_id=1&hash=x' },
    });
    expect(status).toBe(200);
    expect(bff.calls[0]?.headers).toMatchObject({ 'x-telegram-init-data': 'query_id=1&hash=x' });
    expect(bff.calls[0]?.accessToken).toBeUndefined();
  });

  it('relays integration callbacks raw, the caller’s Authorization as x-forwarded-authorization', async () => {
    bff.reply('POST /payments/callback', { data: { message: 'ok' }, status: 202 });
    const route = relayRoute({ to: '/payments/callback' });
    const { status, json } = await invoke(route, {
      method: 'POST',
      url: '/api/payment-callback',
      body: { txnRef: 't1' },
      headers: { authorization: 'Bearer gateway' },
    });
    expect(status).toBe(202);
    expect(json).toEqual({ message: 'ok' });
    expect(bff.calls[0]).toMatchObject({
      path: '/payments/callback',
      body: { txnRef: 't1' },
      headers: { 'x-forwarded-authorization': 'Bearer gateway' },
    });
  });

  it('starts the borrower session at connect and answers the original body', async () => {
    withCsrf();
    bff.reply('POST /borrower-auth/connect', {
      data: {
        borrowerId: '2519',
        userId: 'u9',
        legacy: false,
        tokens: {
          accessToken: 'a',
          accessTokenExpiresAt: new Date(Date.now() + 600_000).toISOString(),
          refreshToken: 'r',
          refreshTokenExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          sessionId: 's',
          idleTimeoutSeconds: 900,
        },
      },
    });
    const { status, json } = await invoke(connect, {
      method: 'POST',
      url: '/api/auth/connect',
      body: { superAppToken: 'Bearer t' },
    });
    expect(status).toBe(200);
    expect(json?.data).toEqual({ borrowerId: '2519', userId: 'u9' });
    const cookie = bff.setCookies.find((c) => c.name === BORROWER_COOKIE);
    const session = await decodeBorrowerSession(cookie?.value, TEST_ENV.AUTH_SECRET);
    expect(session).toMatchObject({ borrowerId: '2519', accessToken: 'a', backendSessionId: 's' });
  });

  it('drops a borrower cookie past its refresh lifetime', async () => {
    const now = Date.now();
    const raw = await encodeBorrowerSession(
      {
        borrowerId: 'b',
        userId: null,
        accessToken: 'a',
        accessTokenExpiresAt: now + 1000,
        refreshToken: 'r',
        refreshTokenExpiresAt: now + 60_000,
        backendSessionId: 's',
      },
      TEST_ENV.AUTH_SECRET,
    );
    expect(await decodeBorrowerSession(raw, TEST_ENV.AUTH_SECRET, now)).not.toBeNull();
    expect(await decodeBorrowerSession(raw, TEST_ENV.AUTH_SECRET, now + 120_000)).toBeNull();
    expect(await decodeBorrowerSession('garbage', TEST_ENV.AUTH_SECRET)).toBeNull();
  });
});
