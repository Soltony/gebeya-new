import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';
import { isYagoutUrl } from '#modules/yagout-checkout/domain/checkout.js';
import {
  readSession,
  type YagoutSession,
  type YagoutSessionRequest,
} from '#modules/yagout-checkout/domain/yagout-session.js';
import { yagoutCheckoutConfigScript, type YagoutCheckoutConfig } from './config.script.js';

/**
 * HTTP client for YagoutPay's hosted checkout (https://portal.yagoutpay.com/docs):
 * our keys are traded for a Bearer token, which creates checkout sessions and
 * reads how they stand. The keys and the token are never logged, nor is a
 * session's checkout address, which lets whoever holds it open the payment.
 */

const TOKEN_TIMEOUT_MS = 10_000;
const CREATE_TIMEOUT_MS = 15_000;
const STATUS_TIMEOUT_MS = 10_000;

/** A token is replaced this long before it ends, so none ends on its way. */
const TOKEN_LEEWAY_SECONDS = 60;
/** For an answer that does not say how long its token lasts (the documentation: one hour). */
const TOKEN_FALLBACK_SECONDS = 5 * 60;

/** After a call without an answer, status checks are left out for this long. */
const OUTAGE_COOLDOWN_MS = 20_000;
/** After YagoutPay refused our keys: asking again only uses up its rate limit. */
const REFUSED_KEYS_COOLDOWN_MS = 60_000;
/** The longest a "slow down" answer is taken for. */
const MAX_RETRY_AFTER_SECONDS = 5 * 60;
const DEFAULT_RETRY_AFTER_SECONDS = 30;

/** DirectPendingPayment.checkoutUrl holds this much. */
const CHECKOUT_URL_MAX = 1_000;

/** No answer at all: network error or timeout. */
export class YagoutNetworkError extends Error {}

/** The call was not made, because of how a recent one went. */
export class YagoutUnavailableError extends YagoutNetworkError {}

/** YagoutPay answered, but not with what was asked for. */
export class YagoutApiError extends Error {
  constructor(
    readonly status: number,
    /** Its error code, e.g. customer_phone_required or ip_not_allowed. */
    readonly code: string | null,
    message: string,
  ) {
    super(message);
  }
}

type JsonObject = Record<string, unknown>;
type Answer = { status: number; body: JsonObject; retryAfterSeconds: number | null };

let cachedToken: { keys: string; value: string; expiresAt: number } | null = null;
let tokenRequest: { keys: string; promise: Promise<string> } | null = null;
let pausedUntil = 0;
let outageUntil = 0;

const asText = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null;

const isObject = (value: unknown): value is JsonObject =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/** A certificate Node does not know: as a rule something here signs HTTPS again (security software, a proxy). */
const UNKNOWN_CERTIFICATE = /SELF_SIGNED_CERT|UNABLE_TO_(GET_ISSUER_CERT|VERIFY_LEAF_SIGNATURE)/;

/**
 * Why a call got no answer. fetch only says "fetch failed" and leaves the reason
 * in its cause: ECONNREFUSED, ENOTFOUND, a certificate it does not trust, ...
 */
function noAnswerReason(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const cause = isObject(error.cause) ? error.cause : {};
  const reason = asText(cause.code) ?? asText(cause.message);
  if (!reason) return error.message;
  const advice = UNKNOWN_CERTIFICATE.test(reason) ? '; see NODE_USE_SYSTEM_CA in .env.example' : '';
  return `${error.message} (${reason}${advice})`;
}

/** The error an unusable answer amounts to, with YagoutPay's own code and explanation. */
function refusal(what: string, answer: Answer): YagoutApiError {
  const code = asText(answer.body.error);
  const said = asText(answer.body.message)?.slice(0, 200);
  return new YagoutApiError(
    answer.status,
    code,
    `${what} answered HTTP ${answer.status}${code ? ` ${code}` : ''}${said ? `: ${said}` : ''}`,
  );
}

/** HTTP client of YagoutPay's hosted checkout: create a session, read one. */
export function yagoutClientScript(deps: ScriptDeps) {
  const { fetch } = deps;
  const { getYagoutCheckoutConfig } = yagoutCheckoutConfigScript(deps);

  async function call(
    config: YagoutCheckoutConfig,
    method: 'GET' | 'POST',
    path: string,
    options: { token?: string; body?: unknown; timeoutMs: number },
  ): Promise<Answer> {
    let status: number;
    let text: string;
    let retryAfter: string | null;
    try {
      const res = await fetch(`${config.baseUrl}${path}`, {
        method,
        headers: {
          Accept: 'application/json',
          ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
          ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        cache: 'no-store',
        // The keys and the token go to the configured address and nowhere else.
        redirect: 'error',
        signal: AbortSignal.timeout(options.timeoutMs),
      });
      status = res.status;
      retryAfter = res.headers.get('retry-after');
      text = await res.text();
    } catch (error) {
      outageUntil = Date.now() + OUTAGE_COOLDOWN_MS;
      throw new YagoutNetworkError(`${method} ${path} got no answer: ${noAnswerReason(error)}`);
    }
    outageUntil = 0;

    let body: unknown = null;
    try {
      body = JSON.parse(text);
    } catch {
      // An error page of something in between: the status says enough.
    }
    const seconds = Number(retryAfter);
    const answer: Answer = {
      status,
      body: isObject(body) ? body : {},
      retryAfterSeconds: retryAfter && Number.isFinite(seconds) ? seconds : null,
    };
    if (status === 429) {
      const wait = answer.retryAfterSeconds ?? DEFAULT_RETRY_AFTER_SECONDS;
      pausedUntil = Date.now() + Math.min(Math.max(wait, 1), MAX_RETRY_AFTER_SECONDS) * 1000;
      throw new YagoutUnavailableError(refusal(`${method} ${path}`, answer).message);
    }
    return answer;
  }

  async function fetchToken(config: YagoutCheckoutConfig, keys: string): Promise<string> {
    const answer = await call(config, 'POST', '/auth/token', {
      body: { client_id: config.clientId, client_secret: config.clientSecret },
      timeoutMs: TOKEN_TIMEOUT_MS,
    });
    const value = asText(answer.body.access_token);
    if (answer.status !== 200 || !value) {
      if (answer.status === 401 || answer.status === 403) {
        pausedUntil = Date.now() + REFUSED_KEYS_COOLDOWN_MS;
      }
      throw refusal('POST /auth/token', answer);
    }
    const said = Number(answer.body.expires_in);
    const seconds = Number.isFinite(said) && said > 0 ? said : TOKEN_FALLBACK_SECONDS;
    cachedToken = {
      keys,
      value,
      expiresAt: Date.now() + Math.max(seconds - TOKEN_LEEWAY_SECONDS, 0) * 1000,
    };
    return value;
  }

  /** The current token, or a new one: calls that need one at the same moment share the request. */
  async function accessToken(
    config: YagoutCheckoutConfig,
  ): Promise<{ value: string; cached: boolean }> {
    const keys = `${config.baseUrl} ${config.clientId}`;
    if (cachedToken?.keys === keys && cachedToken.expiresAt > Date.now())
      return { value: cachedToken.value, cached: true };
    if (tokenRequest?.keys !== keys) {
      const promise = fetchToken(config, keys).finally(() => {
        if (tokenRequest?.promise === promise) tokenRequest = null;
      });
      tokenRequest = { keys, promise };
    }
    return { value: await tokenRequest.promise, cached: false };
  }

  /** `data` of YagoutPay's answer; throws when it says no, or nothing. */
  async function request(
    method: 'GET' | 'POST',
    path: string,
    options: { body?: unknown; timeoutMs: number },
  ): Promise<JsonObject> {
    const config = getYagoutCheckoutConfig();
    if (Date.now() < pausedUntil)
      throw new YagoutUnavailableError('YagoutPay refused a recent call; not asking again yet.');

    let token = await accessToken(config);
    let answer = await call(config, method, path, { ...options, token: token.value });
    if (answer.status === 401) {
      // The token ended before its time, e.g. the key was replaced in YagoutPay's portal.
      if (cachedToken?.value === token.value) cachedToken = null;
      if (token.cached) {
        token = await accessToken(config);
        answer = await call(config, method, path, { ...options, token: token.value });
      }
    }
    const { data } = answer.body;
    const ok = answer.status >= 200 && answer.status < 300 && answer.body.success !== false;
    if (!ok || !isObject(data)) throw refusal(`${method} ${path}`, answer);
    return data;
  }

  /** Opens a session for the customer to pay at `checkoutUrl`. */
  async function createSession(
    body: YagoutSessionRequest,
  ): Promise<{ session: YagoutSession; checkoutUrl: string }> {
    const data = await request('POST', '/checkout/sessions', {
      body,
      timeoutMs: CREATE_TIMEOUT_MS,
    });
    const session = readSession(data);
    const checkoutUrl = asText(data.checkoutUrl);
    if (
      !session ||
      (session.requestId !== null && session.requestId !== body.requestId) ||
      !checkoutUrl ||
      checkoutUrl.length > CHECKOUT_URL_MAX ||
      !isYagoutUrl(checkoutUrl)
    ) {
      throw new YagoutApiError(
        200,
        null,
        'POST /checkout/sessions answered without a usable page.',
      );
    }
    return { session, checkoutUrl };
  }

  /**
   * How the session of one of our attempts stands, with the answer as it came
   * for the payment log. Not asked (YagoutUnavailableError) shortly after a call
   * that got no answer: customers' pages ask often, and each would wait.
   */
  async function getSession(
    requestId: string,
  ): Promise<{ session: YagoutSession; data: JsonObject }> {
    if (Date.now() < outageUntil)
      throw new YagoutUnavailableError('YagoutPay did not answer a recent call.');
    const path = `/checkout/sessions/by-request/${encodeURIComponent(requestId)}`;
    const data = await request('GET', path, { timeoutMs: STATUS_TIMEOUT_MS });
    const session = readSession(data);
    if (!session || (session.requestId !== null && session.requestId !== requestId)) {
      throw new YagoutApiError(200, null, `GET ${path} answered about something else.`);
    }
    return { session, data };
  }

  return { createSession, getSession };
}

export type YagoutClientScript = ReturnType<typeof yagoutClientScript>;
