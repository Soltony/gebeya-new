import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  CUSTOMER_PHONE_FORMATS,
  type CustomerPhoneFormat,
} from '#modules/yagout-checkout/domain/yagout-request.js';
import { isValidYagoutKey } from '#modules/yagout-checkout/infrastructure/yagout-crypto.js';

/**
 * YagoutPay checkout settings (YAGOUTPAY_*), read from the environment on each
 * call, so a restart is all a change needs. YagoutPay is offered only when the
 * required settings are present and valid.
 */

const REQUIRED = [
  'YAGOUTPAY_POST_URL',
  'YAGOUTPAY_MERCHANT_ID',
  'YAGOUTPAY_ENCRYPTION_KEY',
  'YAGOUTPAY_CUSTOMER_EMAIL',
] as const;

/** The integration document's value. */
const DEFAULT_AGGREGATOR_ID = 'yagout';

/** The hand-off page's Content-Security-Policy only lets forms post to these hosts. */
/**
 * YagoutPay's checkout hosts, production and UAT. The web app's CSP lets the
 * hand-off page post to these two only (frontend proxy.ts), so a third host
 * must be added in both places.
 */
const YAGOUTPAY_HOSTS = ['checkout.yagoutpay.com', 'uatcheckout.yagoutpay.com'];

/** What the document allows in email_id. */
const CUSTOMER_EMAIL = /^[A-Za-z0-9._]+@[A-Za-z0-9._]+$/;

/** Letters, digits, "/" and "_" only (document page 5), so the paths hold nothing else. */
const RETURN_PATH = '/api/payments/yagout/return';

export class YagoutCheckoutConfigError extends Error {}

export type YagoutCheckoutConfig = {
  /** The checkout page (…/paymentRedirection/checksumGatewayPage). */
  postUrl: string;
  /** me_id. */
  merchantId: string;
  /** Base64 AES-256 key. */
  encryptionKey: string;
  aggregatorId: string;
  /** email_id: mandatory for YagoutPay, and customers have none on file. */
  customerEmail: string;
  phoneFormat: CustomerPhoneFormat;
  /** Where YagoutPay's page posts the result. */
  successUrl: string;
  failureUrl: string;
};

let lastConfigWarning: string | null = null;

/** YagoutPay checkout settings. */
export function yagoutCheckoutConfigScript(deps: ScriptDeps) {
  const { env, console } = deps;

  function readEnv(name: string): string | null {
    return env[name]?.trim() || null;
  }

  function isYagoutCheckoutConfigured(): boolean {
    return REQUIRED.every((name) => readEnv(name));
  }

  function parsePostUrl(): string {
    const raw = readEnv('YAGOUTPAY_POST_URL')!;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new YagoutCheckoutConfigError('YAGOUTPAY_POST_URL is not a URL.');
    }
    if (url.protocol !== 'https:' || !YAGOUTPAY_HOSTS.includes(url.hostname.toLowerCase())) {
      throw new YagoutCheckoutConfigError(
        `YAGOUTPAY_POST_URL must be an https address on ${YAGOUTPAY_HOSTS.join(' or ')}.`,
      );
    }
    return raw;
  }

  function parsePhoneFormat(): CustomerPhoneFormat {
    const raw = (readEnv('YAGOUTPAY_PHONE_FORMAT') ?? 'local').toLowerCase();
    if (!(CUSTOMER_PHONE_FORMATS as readonly string[]).includes(raw)) {
      throw new YagoutCheckoutConfigError(
        `YAGOUTPAY_PHONE_FORMAT must be one of ${CUSTOMER_PHONE_FORMATS.join(', ')}.`,
      );
    }
    return raw as CustomerPhoneFormat;
  }

  function getYagoutCheckoutConfig(): YagoutCheckoutConfig {
    const missing = REQUIRED.filter((name) => !readEnv(name));
    if (missing.length > 0)
      throw new YagoutCheckoutConfigError(`${missing.join(', ')} not configured.`);

    const encryptionKey = readEnv('YAGOUTPAY_ENCRYPTION_KEY')!;
    if (!isValidYagoutKey(encryptionKey)) {
      throw new YagoutCheckoutConfigError(
        'YAGOUTPAY_ENCRYPTION_KEY must be a 32-byte key in base64.',
      );
    }
    const customerEmail = readEnv('YAGOUTPAY_CUSTOMER_EMAIL')!;
    if (!CUSTOMER_EMAIL.test(customerEmail)) {
      throw new YagoutCheckoutConfigError(
        'YAGOUTPAY_CUSTOMER_EMAIL must be an e-mail address of letters, digits, ".", "_" and "@".',
      );
    }
    const appUrl = readEnv('NEXT_PUBLIC_APP_URL');
    if (!appUrl) throw new YagoutCheckoutConfigError('PUBLIC_APP_URL not configured.');
    const base = `${appUrl.replace(/\/+$/, '')}${RETURN_PATH}`;

    return {
      postUrl: parsePostUrl(),
      merchantId: readEnv('YAGOUTPAY_MERCHANT_ID')!,
      encryptionKey,
      aggregatorId: readEnv('YAGOUTPAY_AGGREGATOR_ID') ?? DEFAULT_AGGREGATOR_ID,
      customerEmail,
      phoneFormat: parsePhoneFormat(),
      successUrl: `${base}/success`,
      failureUrl: `${base}/failure`,
    };
  }

  /**
   * Whether customers may choose YagoutPay: not when it is not configured, or
   * not correctly (logged once per distinct problem).
   */
  function isYagoutCheckoutAvailable(): boolean {
    if (!isYagoutCheckoutConfigured()) return false;
    try {
      getYagoutCheckoutConfig();
      return true;
    } catch (error) {
      if (!(error instanceof YagoutCheckoutConfigError)) throw error;
      if (lastConfigWarning !== error.message) {
        lastConfigWarning = error.message;
        console.error('[yagout-checkout] YagoutPay is off: the configuration is invalid', {
          error: error.message,
        });
      }
      return false;
    }
  }

  return { isYagoutCheckoutConfigured, getYagoutCheckoutConfig, isYagoutCheckoutAvailable };
}

export type YagoutCheckoutConfigScript = ReturnType<typeof yagoutCheckoutConfigScript>;
