import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';
import {
  fakeYagoutEnv,
  fakeYagoutPay,
} from '#modules/yagout-checkout/infrastructure/testing/fake-yagoutpay.js';

const REF = 'refabc123xyz';
const BODY = {
  requestId: REF,
  amount: 250,
  description: 'Order #UMU9VF',
  successUrl: 'https://shop.example.et/back',
  failUrl: 'https://shop.example.et/back',
  cancelUrl: 'https://shop.example.et/back',
};

let yagout: ReturnType<typeof fakeYagoutPay>;
let env: Record<string, string>;
let client: typeof import('./yagout-client.script.js');
let api: ReturnType<typeof client.yagoutClientScript>;

const secondsPass = (seconds: number) => vi.setSystemTime(Date.now() + seconds * 1000);

/** What a call failed with. */
const failure = (promise: Promise<unknown>) =>
  promise.then(
    () => null,
    (error: Error & { status?: number; code?: string }) => error,
  );

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.parse('2026-12-30T09:00:00Z') });
  yagout = fakeYagoutPay();
  vi.stubGlobal('fetch', vi.fn(yagout.fetch));
  env = fakeYagoutEnv();
  Object.assign(process.env, env);
  // The token and the pauses are the module's: each test gets its own.
  vi.resetModules();
  client = await import('./yagout-client.script.js');
  api = client.yagoutClientScript(fakeScriptDeps());
});

afterEach(() => {
  for (const name of Object.keys(env)) delete process.env[name];
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('sessions', () => {
  test('creates one and reads how it stands', async () => {
    const { session, checkoutUrl } = await api.createSession(BODY);
    expect(session).toMatchObject({ sessionId: `cs_test_${REF}`, status: 'open', amount: 250 });
    expect(checkoutUrl).toMatch(/^https:\/\/portal\.yagoutpay\.com\/sandbox\/checkout\//);

    yagout.sessions.get(REF)!.status = 'completed';
    const read = await api.getSession(REF);
    expect(read.session.status).toBe('completed');
    expect(read.data).toMatchObject({ requestId: REF, currency: 'ETB' });
  });

  test('a page anywhere but at YagoutPay is not used', async () => {
    for (const checkoutUrl of ['https://yagoutpay.evil.example/pay', undefined]) {
      yagout.state.refuse = {
        status: 201,
        body: { success: true, data: { sessionId: 'cs_1', status: 'open', checkoutUrl } },
      };
      expect(await failure(api.createSession(BODY))).toBeInstanceOf(client.YagoutApiError);
    }
  });

  test('an answer about another payment is not used', async () => {
    yagout.state.refuse = {
      status: 200,
      body: { success: true, data: { requestId: 'another', status: 'completed' } },
    };
    expect((await failure(api.getSession(REF)))?.message).toMatch(/about something else/);
  });
});

describe('refusals', () => {
  test('say what YagoutPay said, with its code', async () => {
    const error = await failure(api.getSession('refnosuchone'));
    expect(error).toBeInstanceOf(client.YagoutApiError);
    expect(error).toMatchObject({ status: 404, code: 'not_found' });
    expect(error?.message).toMatch(/HTTP 404 not_found: Session not found\.$/);
  });

  test('never repeat a key or a token', async () => {
    process.env.YAGOUTPAY_CLIENT_SECRET = 'wrong';
    const refused = await failure(api.createSession(BODY));
    expect(refused).toMatchObject({ status: 401, code: 'invalid_credentials' });
    expect(refused?.message).not.toContain('wrong');
  });

  test.each([
    ['success: false in a 200', { status: 200, body: { success: false, error: 'odd' } }, 'odd'],
    ['a 200 without data', { status: 200, body: {} }, null],
    ['an error page instead of JSON', { status: 502, body: '<html>Bad gateway</html>' }, null],
  ])('%s is a refusal too', async (_, refuse, code) => {
    yagout.state.refuse = refuse;
    expect(await failure(api.getSession(REF))).toMatchObject({ status: refuse.status, code });
  });
});

describe('the access token', () => {
  test('is shared by all calls until just before it ends', async () => {
    yagout.has(REF);
    await Promise.all([api.getSession(REF), api.getSession(REF), api.createSession(BODY)]);
    secondsPass(3_500);
    await api.getSession(REF);
    expect(yagout.tokensIssued()).toBe(1);

    secondsPass(60);
    await api.getSession(REF);
    expect(yagout.tokensIssued()).toBe(2);
  });

  test('is replaced once when YagoutPay no longer takes it', async () => {
    yagout.has(REF);
    await api.getSession(REF);
    yagout.state.tokens.clear();
    expect((await api.getSession(REF)).session.status).toBe('open');
    expect(yagout.tokensIssued()).toBe(2);
  });

  test('a new one that is refused as well is not asked for forever', async () => {
    yagout.state.refuse = { status: 401, body: { success: false, error: 'unauthorized' } };
    expect(await failure(api.getSession(REF))).toMatchObject({ status: 401, code: 'unauthorized' });
    expect(yagout.tokensIssued()).toBe(1);
  });

  test('other keys get their own', async () => {
    yagout.has(REF);
    await api.getSession(REF);
    Object.assign(process.env, fakeYagoutEnv());
    await api.getSession(REF);
    expect(yagout.tokensIssued()).toBe(2);
  });

  test('refused keys are left alone for a minute', async () => {
    const right = process.env.YAGOUTPAY_CLIENT_SECRET!;
    process.env.YAGOUTPAY_CLIENT_SECRET = 'wrong';
    await failure(api.createSession(BODY));
    expect(await failure(api.createSession(BODY))).toBeInstanceOf(client.YagoutUnavailableError);
    expect(yagout.calls).toHaveLength(1);

    process.env.YAGOUTPAY_CLIENT_SECRET = right;
    secondsPass(61);
    await api.createSession(BODY);
  });
});

describe('when YagoutPay cannot answer', () => {
  test('"slow down" is respected for as long as it says', async () => {
    yagout.has(REF);
    yagout.state.refuse = {
      status: 429,
      body: { success: false, error: 'rate_limited' },
      headers: { 'retry-after': '45' },
    };
    expect(await failure(api.getSession(REF))).toBeInstanceOf(client.YagoutUnavailableError);
    yagout.state.refuse = null;
    const { length } = yagout.calls;

    secondsPass(44);
    expect(await failure(api.getSession(REF))).toBeInstanceOf(client.YagoutUnavailableError);
    expect(await failure(api.createSession(BODY))).toBeInstanceOf(client.YagoutUnavailableError);
    expect(yagout.calls).toHaveLength(length);

    secondsPass(2);
    expect((await api.getSession(REF)).session.status).toBe('open');
  });

  test('after no answer, statuses are not asked for a while; a new payment still tries', async () => {
    yagout.has(REF);
    yagout.state.down = true;
    expect(await failure(api.getSession(REF))).toBeInstanceOf(client.YagoutNetworkError);
    expect(fetch).toHaveBeenCalledTimes(1);

    expect(await failure(api.getSession(REF))).toBeInstanceOf(client.YagoutUnavailableError);
    expect(fetch).toHaveBeenCalledTimes(1);

    yagout.state.down = false;
    await api.createSession(BODY);
    // It answered, so statuses are asked for again at once.
    expect((await api.getSession(REF)).session.status).toBe('open');
  });

  test.each([
    [
      { code: 'SELF_SIGNED_CERT_IN_CHAIN' },
      'fetch failed (SELF_SIGNED_CERT_IN_CHAIN; see NODE_USE_SYSTEM_CA in .env.example)',
    ],
    [{ code: 'ECONNREFUSED' }, 'fetch failed (ECONNREFUSED)'],
    [{ message: 'other side closed' }, 'fetch failed (other side closed)'],
    [undefined, 'fetch failed'],
  ])('says why there was no answer (%j)', async (cause, reason) => {
    vi.mocked(fetch).mockRejectedValueOnce(new TypeError('fetch failed', { cause }));
    expect((await failure(api.createSession(BODY)))?.message).toBe(
      `POST /auth/token got no answer: ${reason}`,
    );
  });
});

test('every call has a time limit and follows no redirect with our keys', async () => {
  await api.createSession(BODY);
  await api.getSession(REF);
  const calls = vi.mocked(fetch).mock.calls;
  expect(calls).toHaveLength(3);
  for (const [, init] of calls) {
    expect(init).toMatchObject({ redirect: 'error', signal: expect.any(AbortSignal) });
  }
});
