import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import type { YagoutPushConfig } from './config.script.js';

/**
 * HTTP client of YagoutPay's API Integration endpoint. One POST of
 * { merchantId, merchantRequest } per payment; the body comes back as
 * received, and the caller decrypts it.
 */

/**
 * No HTTP response. `delivered` is false only when the request certainly
 * never reached YagoutPay (no DNS answer, connection refused, TLS refused),
 * so no wallet was asked; otherwise it may have been processed.
 */
export class YagoutPushNetworkError extends Error {
  constructor(
    message: string,
    readonly delivered: boolean,
  ) {
    super(message);
  }
}

export type YagoutAnswer = { status: number; body: unknown; durationMs: number };

/** Failures that happen before a request is sent. */
const NOT_DELIVERED_CODES = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'CERT_HAS_EXPIRED',
  'ERR_TLS_CERT_ALTNAME_INVALID',
  'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
  'DEPTH_ZERO_SELF_SIGNED_CERT',
  'SELF_SIGNED_CERT_IN_CHAIN',
]);

/** Node's fetch reports "fetch failed" with the system error code in `cause`. */
function errorCode(error: unknown): string | null {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current && typeof current === 'object'; depth++) {
    const code = (current as { code?: unknown }).code;
    if (typeof code === 'string') return code;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

function describe(error: unknown): string {
  if (error instanceof Error) {
    if (error.name === 'TimeoutError' || error.name === 'AbortError') return 'no answer in time';
    const cause = (error as { cause?: unknown }).cause;
    return cause instanceof Error ? `${error.message}: ${cause.message}` : error.message;
  }
  return String(error);
}

/** HTTP client of the YagoutPay API Integration endpoint. */
export function yagoutPushClientScript(deps: ScriptDeps) {
  const { fetch } = deps;

  /**
   * Sends one encrypted payment request and waits for the answer, which
   * comes once the customer has approved or declined it (or YagoutPay gives
   * up). Never retried: a second request would ask the customer again.
   */
  async function postWalletPush(
    config: Pick<YagoutPushConfig, 'apiUrl' | 'merchantId' | 'timeoutMs'>,
    merchantRequest: string,
  ): Promise<YagoutAnswer> {
    const startedAt = Date.now();
    const signal = AbortSignal.timeout(config.timeoutMs);
    let res: Awaited<ReturnType<ScriptDeps['fetch']>>;
    try {
      res = await fetch(config.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ merchantId: config.merchantId, merchantRequest }),
        signal,
      });
    } catch (error) {
      const code = errorCode(error);
      throw new YagoutPushNetworkError(
        `POST ${config.apiUrl} failed: ${describe(error)}${code ? ` (${code})` : ''}`,
        !code || !NOT_DELIVERED_CODES.has(code),
      );
    }

    let text: string;
    try {
      text = await res.text();
    } catch (error) {
      // The answer was on its way: whatever it said is lost.
      throw new YagoutPushNetworkError(
        `Reading the answer from ${config.apiUrl} failed: ${describe(error)}`,
        true,
      );
    }
    let body: unknown = text;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      // Keep the text body.
    }
    return { status: res.status, body, durationMs: Date.now() - startedAt };
  }

  return { postWalletPush };
}

export type YagoutPushClientScript = ReturnType<typeof yagoutPushClientScript>;
