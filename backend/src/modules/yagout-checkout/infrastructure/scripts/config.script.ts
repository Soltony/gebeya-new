import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { isYagoutUrl } from '#modules/yagout-checkout/domain/checkout.js';

/**
 * YagoutPay checkout settings (YAGOUTPAY_*), read from the environment on each
 * call, so a restart is all a change needs. YagoutPay is offered only when the
 * required settings are present and fit together.
 *
 * Its sandbox takes the same calls at another address with test keys. Nothing
 * paid there is real and every payment succeeds, so it must never serve real
 * orders: the server log, the name customers see (YAGOUT_SANDBOX_LABEL) and the
 * payment's own record all say when it is in use.
 */

const REQUIRED = ['YAGOUTPAY_BASE_URL', 'YAGOUTPAY_CLIENT_ID', 'YAGOUTPAY_CLIENT_SECRET'] as const;

/** The attempt's reference follows (frontend app/api/payments/yagout/return/[ref]). */
const RETURN_PATH = '/api/payments/yagout/return';

export class YagoutCheckoutConfigError extends Error {}

export type YagoutCheckoutConfig = {
  /** https://portal.yagoutpay.com/api/v1, or …/api/sandbox/v1 for the sandbox. */
  baseUrl: string;
  /** Publishable key (yp_pk_…). */
  clientId: string;
  /** Secret key (yp_sk_…). */
  clientSecret: string;
  /** No money moves and every payment succeeds. */
  sandbox: boolean;
  /** Where YagoutPay sends the customer back to, for one attempt. */
  returnUrl: (transactionRef: string) => string;
};

/** The last problem or warning logged, so each is logged once and not on every order shown. */
let lastNotice: string | null = null;

/** Whether an address is the sandbox's: …/api/sandbox/v1. */
function isSandboxUrl(baseUrl: string): boolean {
  return new URL(baseUrl).pathname.split('/').includes('sandbox');
}

/** Which YagoutPay a key is for, by its prefix (yp_pk_test_…, yp_sk_live_…); null when it has none. */
function keyMode(key: string): string | null {
  return /^yp_[ps]k_(test|live)_/.exec(key)?.[1] ?? null;
}

/** YagoutPay checkout settings. */
export function yagoutCheckoutConfigScript(deps: ScriptDeps) {
  const { env, console } = deps;

  function readEnv(name: string): string | null {
    return env[name]?.trim() || null;
  }

  /**
   * Whether the address set is the sandbox's, with or without good keys: payments
   * made there stay tests while a key is wrong.
   */
  function isSandbox(): boolean {
    const baseUrl = readEnv('YAGOUTPAY_BASE_URL');
    return baseUrl !== null && isYagoutUrl(baseUrl) && isSandboxUrl(baseUrl);
  }

  function parseBaseUrl(): { baseUrl: string; sandbox: boolean } {
    const baseUrl = readEnv('YAGOUTPAY_BASE_URL')!.replace(/\/+$/, '');
    if (!isYagoutUrl(baseUrl)) {
      throw new YagoutCheckoutConfigError(
        'YAGOUTPAY_BASE_URL must be an https address on yagoutpay.com.',
      );
    }
    return { baseUrl, sandbox: isSandboxUrl(baseUrl) };
  }

  /** YagoutPay refuses test keys on its live address and live keys on the sandbox. */
  function checkKeys(clientId: string, clientSecret: string, sandbox: boolean): void {
    if (clientId.startsWith('yp_sk_') || clientSecret.startsWith('yp_pk_')) {
      throw new YagoutCheckoutConfigError(
        'YAGOUTPAY_CLIENT_ID must be the publishable key (yp_pk_...) and YAGOUTPAY_CLIENT_SECRET the secret key (yp_sk_...).',
      );
    }
    const wanted = sandbox ? 'test' : 'live';
    for (const key of [clientId, clientSecret]) {
      const mode = keyMode(key);
      if (mode && mode !== wanted) {
        throw new YagoutCheckoutConfigError(
          `The YagoutPay keys are ${mode} keys, but YAGOUTPAY_BASE_URL is ${sandbox ? 'the sandbox' : 'the live address'}.`,
        );
      }
    }
  }

  function getYagoutCheckoutConfig(): YagoutCheckoutConfig {
    const missing = REQUIRED.filter((name) => !readEnv(name));
    if (missing.length > 0)
      throw new YagoutCheckoutConfigError(`${missing.join(', ')} not configured.`);

    const { baseUrl, sandbox } = parseBaseUrl();
    const clientId = readEnv('YAGOUTPAY_CLIENT_ID')!;
    const clientSecret = readEnv('YAGOUTPAY_CLIENT_SECRET')!;
    checkKeys(clientId, clientSecret, sandbox);

    const appUrl = readEnv('NEXT_PUBLIC_APP_URL')?.replace(/\/+$/, '');
    if (!appUrl) throw new YagoutCheckoutConfigError('PUBLIC_APP_URL not configured.');
    if (!sandbox && !appUrl.startsWith('https://')) {
      throw new YagoutCheckoutConfigError(
        'PUBLIC_APP_URL must be https: YagoutPay sends customers back there.',
      );
    }
    return {
      baseUrl,
      clientId,
      clientSecret,
      sandbox,
      returnUrl: (transactionRef) =>
        `${appUrl}${RETURN_PATH}/${encodeURIComponent(transactionRef)}`,
    };
  }

  function noticeOnce(level: 'warn' | 'error', message: string, details?: object): void {
    const notice = JSON.stringify([message, details]);
    if (lastNotice === notice) return;
    lastNotice = notice;
    console[level](message, ...(details ? [details] : []));
  }

  /**
   * How YagoutPay is on offer: null when it is not set up, or not correctly
   * (logged once per distinct problem).
   */
  function yagoutCheckoutMode(): 'LIVE' | 'SANDBOX' | null {
    if (!REQUIRED.some((name) => readEnv(name))) return null;
    try {
      if (!getYagoutCheckoutConfig().sandbox) return 'LIVE';
      noticeOnce(
        'warn',
        "[yagout-checkout] YagoutPay's sandbox is in use: no money moves and every payment succeeds. Never use it for real orders.",
      );
      return 'SANDBOX';
    } catch (error) {
      if (!(error instanceof YagoutCheckoutConfigError)) throw error;
      noticeOnce('error', '[yagout-checkout] YagoutPay is off: the configuration is invalid', {
        error: error.message,
      });
      return null;
    }
  }

  /** The secret YagoutPay signs webhooks with (whsec_…); null when none is set. */
  function getYagoutWebhookSecret(): string | null {
    return readEnv('YAGOUTPAY_WEBHOOK_SECRET');
  }

  return { getYagoutCheckoutConfig, yagoutCheckoutMode, isSandbox, getYagoutWebhookSecret };
}

export type YagoutCheckoutConfigScript = ReturnType<typeof yagoutCheckoutConfigScript>;
