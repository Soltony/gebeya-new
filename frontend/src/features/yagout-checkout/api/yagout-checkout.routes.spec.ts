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

const { loadYagoutCheckout, loadYagoutHandoff, yagoutReturn, yagoutWebhook } =
  await import('./yagout-checkout.routes');

const REF = 'refabc123xyz';
const PAGE = 'https://portal.yagoutpay.com/checkout/cs_1?t=secret';
const RESULT = '/pay/yagout/result';
const view = {
  state: 'OPEN',
  amount: 250,
  orderRef: '#UMU9VF',
  merchantName: 'Hello Beg',
  channel: 'WEB',
  orderPath: '/store/orders/o1',
  message: null,
  checkoutUrl: PAGE,
};

/** Where a handler sends the browser for a payment. */
async function destination(handler: unknown, ref: string = REF, method = 'GET') {
  const { status, res } = await invoke(handler as never, { method, url: '/x', params: { ref } });
  expect(status).toBe(303);
  expect(res.headers.get('cache-control')).toBe('no-store');
  return res.headers.get('location');
}

beforeEach(() => bff.reset());

describe('loadYagoutHandoff', () => {
  const show = (changes: Partial<Record<keyof typeof view, unknown>> = {}) =>
    bff.reply(`GET /yagout-checkout/${REF}`, { data: { ...view, ...changes } });

  it('leads to YagoutPay’s page while the payment can be made there', async () => {
    show();
    expect(await loadYagoutHandoff(REF)).toEqual({ url: PAGE, view });
  });

  it('once there is nothing to pay, leads to the order, or to the result for a Telegram customer', async () => {
    show({ state: 'PAID', checkoutUrl: null });
    expect(await loadYagoutHandoff(REF)).toEqual({ path: '/store/orders/o1' });
    show({ state: 'PAID', checkoutUrl: null, channel: 'TELEGRAM', orderPath: null });
    expect(await loadYagoutHandoff(REF)).toEqual({ path: `${RESULT}?ref=${REF}` });
  });

  it.each(['https://evil.example/checkout', 'http://portal.yagoutpay.com/', 'javascript:alert(1)'])(
    'leads nobody to a page that is not YagoutPay’s: %s',
    async (checkoutUrl) => {
      show({ checkoutUrl });
      expect(await loadYagoutHandoff(REF)).toEqual({ path: '/store/orders/o1' });
    },
  );

  it('a payment that cannot be found, or a backend that cannot be reached, still leads to a page', async () => {
    bff.reply(`GET /yagout-checkout/${REF}`, bff.error(404, 'NOT_FOUND'));
    expect(await loadYagoutHandoff(REF)).toEqual({ path: RESULT });
    bff.reply(`GET /yagout-checkout/${REF}`, bff.error(503, 'UNAVAILABLE'));
    expect(await loadYagoutHandoff(REF)).toEqual({ path: RESULT });
  });
});

describe('yagoutReturn', () => {
  it.each(['GET', 'POST'])('sends the browser where the backend says (%s)', async (method) => {
    bff.reply('POST /yagout-checkout/return', { data: { path: '/store/orders/o1' } });
    expect(await destination(yagoutReturn, REF, method)).toBe('/store/orders/o1');
    expect(bff.calls).toHaveLength(1);
    expect(bff.calls[0]?.body).toEqual({ ref: REF });
  });

  it('nothing the address says about the result is passed on', async () => {
    bff.reply('POST /yagout-checkout/return', { data: { path: RESULT } });
    await invoke(yagoutReturn as never, {
      url: `/api/payments/yagout/return/${REF}?status=completed&amount=250`,
      params: { ref: REF },
    });
    expect(bff.calls[0]).toMatchObject({ path: '/yagout-checkout/return', body: { ref: REF } });
    expect(bff.calls[0]?.query).toBeUndefined();
  });

  it('always ends in a page, even when the backend cannot be reached', async () => {
    bff.reply('POST /yagout-checkout/return', bff.error(503, 'UNAVAILABLE'));
    expect(await destination(yagoutReturn)).toBe(RESULT);
  });

  it.each(['https://evil.example/', '//evil.example/', '/\\evil.example'])(
    'never redirects off the site, whatever comes back: %s',
    async (path) => {
      bff.reply('POST /yagout-checkout/return', { data: { path } });
      expect(await destination(yagoutReturn)).toBe(RESULT);
    },
  );
});

describe('yagoutWebhook', () => {
  const deliver = (body: string, headers: Record<string, string> = {}) =>
    invoke(yagoutWebhook as never, {
      method: 'POST',
      url: '/api/payments/yagout/webhook',
      headers: { 'x-yagoutpay-signature': 't=1,v1=abc', ...headers },
      body,
    });

  it('passes the body on exactly as it came, since the signature covers it', async () => {
    const body =
      '{ "type":"payment.succeeded",\n "data": {"requestId":"ref1","note":"ሰላም \\u0041"} }';
    const { status, json } = await deliver(body);
    expect(status).toBe(200);
    expect(json).toEqual({ received: true });
    expect(bff.calls[0]).toMatchObject({
      path: '/yagout-checkout/webhook',
      body: { rawBody: body, signature: 't=1,v1=abc' },
    });
  });

  it('a bad signature is refused; anything else asks YagoutPay to send it again', async () => {
    bff.reply('POST /yagout-checkout/webhook', bff.error(401, 'UNAUTHORIZED'));
    expect((await deliver('{}')).status).toBe(401);
    for (const status of [503, 500, 400, 0]) {
      bff.reply('POST /yagout-checkout/webhook', bff.error(status, 'X'));
      expect((await deliver('{}')).status, String(status)).toBe(503);
    }
  });

  it('what is far too long to be an event is not passed on', async () => {
    expect((await deliver('x'.repeat(64 * 1024 + 1))).status).toBe(413);
    expect((await deliver('{}', { 'content-length': '10000000' })).status).toBe(413);
    expect(bff.calls).toHaveLength(0);
  });
});

it('both routes declare that there is no session or CSRF token', () => {
  for (const handler of [yagoutReturn, yagoutWebhook]) {
    expect(handler.selfAuthenticated).toBe(true);
  }
});

describe('loadYagoutCheckout', () => {
  it('reads the attempt by its reference', async () => {
    bff.reply(`GET /yagout-checkout/${REF}`, { data: view });
    expect(await loadYagoutCheckout(REF)).toEqual(view);
  });

  it('is null when there is none, or no answer', async () => {
    bff.reply('GET /yagout-checkout/refnosuchone', bff.error(404, 'NOT_FOUND'));
    expect(await loadYagoutCheckout('refnosuchone')).toBeNull();
  });

  it.each([undefined, '', '../users', 'ref%2F..', ['refabc123xyz'], 'a'.repeat(71)])(
    'does not ask about what is no reference: %j',
    async (ref) => {
      expect(await loadYagoutCheckout(ref)).toBeNull();
      expect(bff.calls).toHaveLength(0);
    },
  );
});
