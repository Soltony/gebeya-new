import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bff, invoke } from '@/testing/bff';

vi.mock('server-only', () => ({}));
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn(), child: vi.fn() },
}));
vi.mock('next/headers', async () => (await import('@/testing/bff')).nextHeadersModule());
vi.mock('@/infrastructure/config/env', async () => (await import('@/testing/bff')).envModule());
vi.mock('@/infrastructure/api/backend', async () =>
  (await import('@/testing/bff')).backendModule(),
);

const { loadYagoutCheckout, yagoutReturn, yagoutReturnPage } =
  await import('./yagout-checkout.routes');

/** The form YagoutPay's page posts, as a browser sends it. */
const post = (outcome: string, form: Record<string, string> = {}) =>
  invoke(yagoutReturn as never, {
    method: 'POST',
    url: `/api/payments/yagout/return/${outcome}`,
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form).toString(),
    params: { outcome },
  });

const backendCalls = () => bff.calls.filter((c) => c.path === '/yagout-checkout/return');

beforeEach(() => bff.reset());

describe('yagoutReturn', () => {
  it('relays the encrypted fields and sends the browser where the backend says', async () => {
    bff.reply('POST /yagout-checkout/return', { data: { path: '/store/orders/o1' } });

    const { status, res } = await post('success', {
      me_id: '202507070002',
      txn_response: 'ENCRYPTED+/=',
      pg_details: 'PG',
      txn_details: 'TXN',
      other_details: 'OTHER',
      fraud_details: 'FRAUD',
    });

    expect(status).toBe(303);
    expect(res.headers.get('location')).toBe('/store/orders/o1');
    expect(backendCalls()[0]?.body).toEqual({
      outcome: 'success',
      me_id: '202507070002',
      txn_response: 'ENCRYPTED+/=',
      pg_details: 'PG',
      txn_details: 'TXN',
      other_details: 'OTHER',
      fraud_details: 'FRAUD',
    });
  });

  it('relays only the fields YagoutPay sends', async () => {
    bff.reply('POST /yagout-checkout/return', { data: { path: '/pay/yagout/result' } });
    await post('success', { txn_response: 'X', isAdmin: 'true', status: 'Successful' });
    expect(backendCalls()[0]?.body).toEqual({ outcome: 'success', txn_response: 'X' });
  });

  it('anything but "success" in the URL is a failure hint', async () => {
    bff.reply('POST /yagout-checkout/return', { data: { path: '/pay/yagout/result' } });
    await post('anything', { txn_response: 'X' });
    expect(backendCalls()[0]?.body).toMatchObject({ outcome: 'failure' });
  });

  it('always ends in a page, even when the backend cannot be reached', async () => {
    bff.reply('POST /yagout-checkout/return', bff.error(503, 'UNAVAILABLE'));
    const { status, res } = await post('success', { txn_response: 'X' });
    expect(status).toBe(303);
    expect(res.headers.get('location')).toBe('/pay/yagout/result');
  });

  it('a body that is no form still ends in a page', async () => {
    const { status, res } = await invoke(yagoutReturn as never, {
      method: 'POST',
      url: '/api/payments/yagout/return/success',
      body: { not: 'a form' },
      params: { outcome: 'success' },
    });
    expect(status).toBe(303);
    expect(res.headers.get('location')).toBe('/pay/yagout/result');
  });

  it.each(['https://evil.example/', '//evil.example/', '/\\evil.example'])(
    'never redirects off the site, whatever comes back: %s',
    async (path) => {
      bff.reply('POST /yagout-checkout/return', { data: { path } });
      const { res } = await post('success', { txn_response: 'X' });
      expect(res.headers.get('location')).toBe('/pay/yagout/result');
    },
  );

  it('declares that its caller authenticates itself: there is no session or CSRF token', () => {
    expect((yagoutReturn as unknown as { selfAuthenticated: boolean }).selfAuthenticated).toBe(
      true,
    );
  });
});

describe('yagoutReturnPage', () => {
  it('someone reloading the return URL lands on the result page', async () => {
    const { status, res } = await invoke(yagoutReturnPage as never, {
      url: '/api/payments/yagout/return/success',
      params: { outcome: 'success' },
    });
    expect(status).toBe(303);
    expect(res.headers.get('location')).toBe('/pay/yagout/result');
    expect(bff.calls).toHaveLength(0);
  });
});

describe('loadYagoutCheckout', () => {
  it('reads the attempt by its reference', async () => {
    const view = { state: 'PAID', amount: 250 };
    bff.reply('GET /yagout-checkout/refabc123xyz', { data: view });
    expect(await loadYagoutCheckout('refabc123xyz')).toEqual(view);
  });

  it('is null when there is none, or no answer', async () => {
    bff.reply('GET /yagout-checkout/refnosuchone', bff.error(404, 'NOT_FOUND'));
    expect(await loadYagoutCheckout('refnosuchone')).toBeNull();
  });
});
