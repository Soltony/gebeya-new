/* Moved from gebeya/src/lib/nib-push/config.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import type { ChecksumMode } from '#modules/nib-push/infrastructure/crypto.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const REQUIRED = [
  'NIB_PUSH_BASE_URL',
  'NIB_PUSH_USERNAME',
  'NIB_PUSH_PASSWORD',
  'NIB_PUSH_COMPANY',
] as const;

/**
 * NIB push-payment (USSD push) settings, read from the environment on each
 * call so a restart is the only thing needed after changing them. See the
 * "NIB USSD Push Payments" section of README.md for what each one does.
 */

export class NibPushConfigError extends Error {}

export type NibPushConfig = {
  baseUrl: string;
  username: string;
  password: string;
  /** Our company identifier code, which we register with the bank (§10.3): short, ALL CAPS, e.g. NIBBANK. */
  company: string;
  checksum: ChecksumMode;
  /** How long the transfer (PIN prompt) request may take before it counts as unanswered. */
  transferTimeoutMs: number;
  /** How long a status check may take. */
  statusTimeoutMs: number;
};

/** The bank has taken over 20 s to answer a transfer whose prompt it did send. */
const DEFAULT_TRANSFER_TIMEOUT_SECONDS = 60;
const DEFAULT_STATUS_TIMEOUT_SECONDS = 20;

/** NIB push-payment settings (NIB_PUSH_*). */
export function nibPushConfigScript(deps: ScriptDeps) {
  const { env } = deps;
  function readEnv(name: string): string | null {
    return env[name]?.trim() || null;
  }

  function isNibPushEnabled(): boolean {
    return REQUIRED.every((name) => readEnv(name));
  }

  function getNibPushConfig(): NibPushConfig {
    const missing = REQUIRED.filter((name) => !readEnv(name));
    if (missing.length > 0) throw new NibPushConfigError(`${missing.join(', ')} not configured.`);

    const checksum = (readEnv('NIB_PUSH_CHECKSUM') || 'bytes').toLowerCase();
    if (checksum !== 'bytes' && checksum !== 'hex') {
      throw new NibPushConfigError(
        `NIB_PUSH_CHECKSUM must be "bytes" or "hex", got "${checksum}".`,
      );
    }

    return {
      baseUrl: readEnv('NIB_PUSH_BASE_URL')!.replace(/\/+$/, ''),
      username: readEnv('NIB_PUSH_USERNAME')!,
      password: readEnv('NIB_PUSH_PASSWORD')!,
      company: readEnv('NIB_PUSH_COMPANY')!,
      checksum,
      transferTimeoutMs: seconds(
        'NIB_PUSH_TRANSFER_TIMEOUT_SECONDS',
        DEFAULT_TRANSFER_TIMEOUT_SECONDS,
        10,
        110,
      ),
      statusTimeoutMs: seconds(
        'NIB_PUSH_STATUS_TIMEOUT_SECONDS',
        DEFAULT_STATUS_TIMEOUT_SECONDS,
        5,
        60,
      ),
    };
  }

  /** A whole number of seconds from `name` (or the default), in milliseconds. */
  function seconds(name: string, fallback: number, min: number, max: number): number {
    const raw = readEnv(name);
    const value = raw === null ? fallback : Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new NibPushConfigError(`${name} must be a whole number from ${min} to ${max}.`);
    }
    return value * 1000;
  }

  /** The bank's public key (base64), used only when get-pub-key does not answer. */
  function getBankPublicKeyFallback(): string | null {
    return readEnv('NIB_PUSH_BANK_PUBLIC_KEY');
  }

  /** Basic-auth credentials the bank uses on callbacks and on our public-key URL (§10.1, §10.2). */
  function getCallbackCredentials(): { username: string; password: string } | null {
    const username = readEnv('NIB_PUSH_CALLBACK_USERNAME');
    const password = readEnv('NIB_PUSH_CALLBACK_PASSWORD');
    return username && password ? { username, password } : null;
  }

  /**
   * Our long-term secp256k1 private key (64 hex characters or base64). The bank
   * holds its public half (§10.2) and encrypts callbacks to it.
   */
  function getServerPrivateKey(): Buffer | null {
    const value = readEnv('NIB_PUSH_SERVER_PRIVATE_KEY');
    if (!value) return null;
    const key = /^[0-9a-fA-F]{64}$/.test(value)
      ? Buffer.from(value, 'hex')
      : Buffer.from(value, 'base64');
    if (key.length !== 32)
      throw new NibPushConfigError(
        'NIB_PUSH_SERVER_PRIVATE_KEY must be a 32-byte secp256k1 key in hex or base64.',
      );
    return key;
  }

  return {
    isNibPushEnabled,
    getNibPushConfig,
    getBankPublicKeyFallback,
    getCallbackCredentials,
    getServerPrivateKey,
  };
}

export type NibPushConfigScript = ReturnType<typeof nibPushConfigScript>;
