import { beforeEach, describe, expect, test, vi } from 'vitest';
import { fakeScriptDeps } from '#modules/gebeya-core/infrastructure/testing/fake-script-deps.js';

const SANDBOX = {
  YAGOUTPAY_BASE_URL: 'https://portal.yagoutpay.com/api/sandbox/v1',
  YAGOUTPAY_CLIENT_ID: 'yp_pk_test_abc',
  YAGOUTPAY_CLIENT_SECRET: 'yp_sk_test_abc',
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000/',
};
const LIVE = {
  YAGOUTPAY_BASE_URL: 'https://portal.yagoutpay.com/api/v1/',
  YAGOUTPAY_CLIENT_ID: 'yp_pk_live_abc',
  YAGOUTPAY_CLIENT_SECRET: 'yp_sk_live_abc',
  NEXT_PUBLIC_APP_URL: 'https://shop.example.et',
};

const warn = vi.fn<(...args: unknown[]) => void>();
const error = vi.fn<(...args: unknown[]) => void>();
let yagoutCheckoutConfigScript: typeof import('./config.script.js').yagoutCheckoutConfigScript;

/** The settings script, reading `env`. */
function settings(env: Record<string, string | undefined>) {
  const deps = fakeScriptDeps({ env });
  return yagoutCheckoutConfigScript({ ...deps, console: { ...deps.console, warn, error } });
}

beforeEach(async () => {
  vi.clearAllMocks();
  // Which problem was logged last is the module's: each test gets its own.
  vi.resetModules();
  ({ yagoutCheckoutConfigScript } = await import('./config.script.js'));
});

test('nothing set: not on offer, and nothing to say about it', () => {
  expect(settings({}).yagoutCheckoutMode()).toBeNull();
  expect(settings({ YAGOUTPAY_WEBHOOK_SECRET: 'whsec_1' }).yagoutCheckoutMode()).toBeNull();
  expect(error).not.toHaveBeenCalled();
});

test('the live address with live keys', () => {
  const { getYagoutCheckoutConfig, yagoutCheckoutMode } = settings(LIVE);
  expect(yagoutCheckoutMode()).toBe('LIVE');
  expect(warn).not.toHaveBeenCalled();
  const config = getYagoutCheckoutConfig();
  expect(config).toMatchObject({ baseUrl: 'https://portal.yagoutpay.com/api/v1', sandbox: false });
  expect(config.returnUrl('refabc123xyz')).toBe(
    'https://shop.example.et/api/payments/yagout/return/refabc123xyz',
  );
});

test('the sandbox works from a developer’s machine, and the log says it is not real', () => {
  const { getYagoutCheckoutConfig, yagoutCheckoutMode } = settings(SANDBOX);
  expect(yagoutCheckoutMode()).toBe('SANDBOX');
  expect(yagoutCheckoutMode()).toBe('SANDBOX');
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn.mock.calls[0]![0]).toMatch(/sandbox is in use.*Never use it for real orders/);
  expect(getYagoutCheckoutConfig()).toMatchObject({ sandbox: true });
  expect(getYagoutCheckoutConfig().returnUrl('ref1')).toBe(
    'http://localhost:3000/api/payments/yagout/return/ref1',
  );
});

describe('settings that do not fit together turn it off, with one line in the log', () => {
  test.each([
    ['one missing', { ...LIVE, YAGOUTPAY_CLIENT_SECRET: ' ' }, /CLIENT_SECRET not configured/],
    ['another host', { ...LIVE, YAGOUTPAY_BASE_URL: 'https://pay.example.et/v1' }, /BASE_URL must/],
    ['plain http', { ...LIVE, YAGOUTPAY_BASE_URL: 'http://portal.yagoutpay.com/v1' }, /https/],
    [
      'the keys swapped',
      {
        ...LIVE,
        YAGOUTPAY_CLIENT_ID: LIVE.YAGOUTPAY_CLIENT_SECRET,
        YAGOUTPAY_CLIENT_SECRET: LIVE.YAGOUTPAY_CLIENT_ID,
      },
      /publishable key/,
    ],
    [
      'test keys on the live address',
      { ...SANDBOX, YAGOUTPAY_BASE_URL: LIVE.YAGOUTPAY_BASE_URL },
      /are test keys.*the live address/,
    ],
    [
      'live keys on the sandbox',
      { ...LIVE, YAGOUTPAY_BASE_URL: SANDBOX.YAGOUTPAY_BASE_URL },
      /are live keys.*the sandbox/,
    ],
    ['no address of our own', { ...LIVE, NEXT_PUBLIC_APP_URL: '' }, /PUBLIC_APP_URL not/],
    [
      'live payments coming back over http',
      { ...LIVE, NEXT_PUBLIC_APP_URL: 'http://shop.example.et' },
      /PUBLIC_APP_URL must be https/,
    ],
  ])('%s', (_, env, problem) => {
    const { yagoutCheckoutMode } = settings(env);
    expect(yagoutCheckoutMode()).toBeNull();
    expect(yagoutCheckoutMode()).toBeNull();
    expect(error).toHaveBeenCalledTimes(1);
    const logged = JSON.stringify(error.mock.calls[0]);
    expect(logged).toMatch(problem);
    expect(logged).not.toMatch(/yp_[ps]k_(test|live)_abc/);
  });
});

test('payments are tests while the address is the sandbox, whatever the keys', () => {
  expect(settings(SANDBOX).isSandbox()).toBe(true);
  expect(settings({ YAGOUTPAY_BASE_URL: SANDBOX.YAGOUTPAY_BASE_URL }).isSandbox()).toBe(true);
  expect(settings(LIVE).isSandbox()).toBe(false);
  expect(settings({}).isSandbox()).toBe(false);
  expect(settings({ YAGOUTPAY_BASE_URL: 'https://example.et/sandbox/v1' }).isSandbox()).toBe(false);
  expect(settings({ YAGOUTPAY_BASE_URL: 'not an address' }).isSandbox()).toBe(false);
});

test('the webhook secret is optional', () => {
  expect(settings(LIVE).getYagoutWebhookSecret()).toBeNull();
  expect(settings({ YAGOUTPAY_WEBHOOK_SECRET: ' whsec_1 ' }).getYagoutWebhookSecret()).toBe(
    'whsec_1',
  );
});
