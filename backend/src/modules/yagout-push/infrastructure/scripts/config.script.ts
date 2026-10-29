import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import {
  WALLET_CODE_PATTERN,
  WALLET_REQUEST_MAX_SECONDS,
  YAGOUT_WALLETS,
} from '#modules/yagout-push/domain/wallets.js';
import {
  WALLET_PHONE_FORMATS,
  type WalletPhoneFormat,
} from '#modules/yagout-push/domain/yagout-request.js';
import { isValidYagoutKey } from '#modules/yagout-push/infrastructure/yagout-crypto.js';

/**
 * YagoutPay wallet push settings (YAGOUTPAY_*), read from the environment on
 * each call, so a restart is all a change needs. Wallet payments are offered
 * only when the three required settings are present and valid.
 */

const REQUIRED = [
  'YAGOUTPAY_API_URL',
  'YAGOUTPAY_MERCHANT_ID',
  'YAGOUTPAY_ENCRYPTION_KEY',
] as const;

/** The integration document's test values; production values come from YagoutPay. */
const DEFAULT_AGGREGATOR_ID = 'yagout';
const DEFAULT_PG_ID = '67ee846571e740418d688c3f';
const DEFAULT_PAYMODE = 'WA';
const DEFAULT_SCHEME_ID = '7';

export const DEFAULT_TIMEOUT_SECONDS = 180;
const MIN_TIMEOUT_SECONDS = 30;

export class YagoutPushConfigError extends Error {}

export type YagoutPushConfig = {
  /** The API Integration URL (…/apiRedirection/apiIntegration). */
  apiUrl: string;
  /** me_id. */
  merchantId: string;
  /** Base64 AES-256 key. */
  encryptionKey: string;
  aggregatorId: string;
  /** wallet_type values customers can choose, in display order. */
  wallets: string[];
  pgId: string;
  paymode: string;
  schemeId: string;
  /** How long to wait for the answer (the customer approves while we wait). */
  timeoutMs: number;
  /** cust_details.emailId: customers have none on file; YagoutPay may require one. */
  customerEmail: string;
  phoneFormat: WalletPhoneFormat;
};

let lastConfigWarning: string | null = null;

/** YagoutPay wallet push settings. */
export function yagoutPushConfigScript(deps: ScriptDeps) {
  const { env, console } = deps;

  function readEnv(name: string): string | null {
    return env[name]?.trim() || null;
  }

  function isYagoutPushEnabled(): boolean {
    return REQUIRED.every((name) => readEnv(name));
  }

  function parseWallets(): string[] {
    const raw = readEnv('YAGOUTPAY_WALLETS') ?? YAGOUT_WALLETS.join(',');
    const wallets = [
      ...new Set(
        raw
          .split(',')
          .map((w) => w.trim().toLowerCase())
          .filter(Boolean),
      ),
    ];
    const invalid = wallets.filter((w) => !WALLET_CODE_PATTERN.test(w));
    if (invalid.length > 0) {
      throw new YagoutPushConfigError(
        `YAGOUTPAY_WALLETS has invalid entries: ${invalid.join(', ')}.`,
      );
    }
    if (wallets.length === 0) throw new YagoutPushConfigError('YAGOUTPAY_WALLETS lists no wallet.');
    return wallets;
  }

  function parseTimeoutMs(): number {
    const raw = readEnv('YAGOUTPAY_TIMEOUT_SECONDS');
    const seconds = raw === null ? DEFAULT_TIMEOUT_SECONDS : Number(raw);
    if (
      !Number.isInteger(seconds) ||
      seconds < MIN_TIMEOUT_SECONDS ||
      seconds > WALLET_REQUEST_MAX_SECONDS
    ) {
      throw new YagoutPushConfigError(
        `YAGOUTPAY_TIMEOUT_SECONDS must be a whole number from ${MIN_TIMEOUT_SECONDS} to ${WALLET_REQUEST_MAX_SECONDS}.`,
      );
    }
    return seconds * 1000;
  }

  function parsePhoneFormat(): WalletPhoneFormat {
    const raw = (readEnv('YAGOUTPAY_PHONE_FORMAT') ?? 'national').toLowerCase();
    if (!(WALLET_PHONE_FORMATS as readonly string[]).includes(raw)) {
      throw new YagoutPushConfigError(
        `YAGOUTPAY_PHONE_FORMAT must be one of ${WALLET_PHONE_FORMATS.join(', ')}.`,
      );
    }
    return raw as WalletPhoneFormat;
  }

  function getYagoutPushConfig(): YagoutPushConfig {
    const missing = REQUIRED.filter((name) => !readEnv(name));
    if (missing.length > 0)
      throw new YagoutPushConfigError(`${missing.join(', ')} not configured.`);

    const encryptionKey = readEnv('YAGOUTPAY_ENCRYPTION_KEY')!;
    if (!isValidYagoutKey(encryptionKey)) {
      throw new YagoutPushConfigError('YAGOUTPAY_ENCRYPTION_KEY must be a 32-byte key in base64.');
    }

    return {
      apiUrl: readEnv('YAGOUTPAY_API_URL')!,
      merchantId: readEnv('YAGOUTPAY_MERCHANT_ID')!,
      encryptionKey,
      aggregatorId: readEnv('YAGOUTPAY_AGGREGATOR_ID') ?? DEFAULT_AGGREGATOR_ID,
      wallets: parseWallets(),
      pgId: readEnv('YAGOUTPAY_PG_ID') ?? DEFAULT_PG_ID,
      paymode: readEnv('YAGOUTPAY_PAYMODE') ?? DEFAULT_PAYMODE,
      schemeId: readEnv('YAGOUTPAY_SCHEME_ID') ?? DEFAULT_SCHEME_ID,
      timeoutMs: parseTimeoutMs(),
      customerEmail: readEnv('YAGOUTPAY_CUSTOMER_EMAIL') ?? '',
      phoneFormat: parsePhoneFormat(),
    };
  }

  /**
   * The wallets customers may choose: none when YagoutPay is not configured,
   * or not correctly (logged once per distinct problem).
   */
  function enabledWallets(): string[] {
    if (!isYagoutPushEnabled()) return [];
    try {
      return getYagoutPushConfig().wallets;
    } catch (error) {
      if (!(error instanceof YagoutPushConfigError)) throw error;
      if (lastConfigWarning !== error.message) {
        lastConfigWarning = error.message;
        console.error('[yagout-push] wallet payments are off: the configuration is invalid', {
          error: error.message,
        });
      }
      return [];
    }
  }

  return { isYagoutPushEnabled, getYagoutPushConfig, enabledWallets };
}

export type YagoutPushConfigScript = ReturnType<typeof yagoutPushConfigScript>;
