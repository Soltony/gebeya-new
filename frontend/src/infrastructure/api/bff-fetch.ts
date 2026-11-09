import { CSRF_HEADER, SESSION_EXPIRED_EVENT } from '@/infrastructure/api/api-fetch';
import { CSRF_FAILED, csrfToken, forgetCsrfToken } from '@/infrastructure/api/csrf-token';
import { isApiErrorResponse, SESSION_ENDING_CODES, type ApiSuccessResponse } from '@/shared/types';

/**
 * `fetch` for the screens moved from Gebeya, which call the BFF with plain
 * `fetch('/api/...')` and read the original JSON bodies. Same-origin `/api/`
 * calls get the AppCore request headers (correlation id, CSRF token on
 * state-changing calls) and their envelope is unwrapped back into the body
 * the screen expects:
 *
 *   success  { success: true, data }         → `data`, same status
 *   failure  { success: false, error }       → `{ error, message, code, ... }`, same status
 *
 * (details of a failure are spread into the body, as the original routes sent
 * them next to `error`; field issues are also exposed as `issues`). Files,
 * images and every other non-envelope answer pass through untouched, as do
 * calls to other origins.
 */
export async function bffFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const url = urlOf(input);
  if (!isBffUrl(url)) return fetch(input, init);

  const method = (init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = new Headers(
    init.headers ?? (input instanceof Request ? input.headers : undefined),
  );
  if (!headers.has('x-correlation-id')) headers.set('x-correlation-id', crypto.randomUUID());
  headers.set('x-requested-with', 'appcore');
  const mutating = method !== 'GET' && method !== 'HEAD';
  const send = async () => {
    const attempt = new Headers(headers);
    if (mutating) {
      const csrf = await csrfToken();
      if (csrf) attempt.set(CSRF_HEADER, csrf);
    }
    return fetch(input, {
      cache: 'no-store',
      ...init,
      headers: attempt,
      credentials: 'same-origin',
    });
  };

  let res = await send();
  // The BFF no longer knows the token: refused before anything happened, so
  // send it once more with a fresh one (when the body can be sent again).
  if (mutating && res.status === 403 && resendable(input, init) && (await isCsrfRefusal(res))) {
    forgetCsrfToken();
    res = await send();
  }
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) return res;

  let payload: unknown;
  try {
    payload = await res.clone().json();
  } catch {
    return res;
  }
  if (isApiErrorResponse(payload)) {
    const { code, message, details } = payload.error;
    if (SESSION_ENDING_CODES.has(code) && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT, { detail: { code } }));
    }
    const extra = details && !Array.isArray(details) ? details : {};
    return json(res, {
      ...extra,
      ...(Array.isArray(details) ? { issues: details } : {}),
      error: message,
      message,
      code,
      correlationId: payload.correlationId,
    });
  }
  if (isSuccessEnvelope(payload)) return json(res, payload.data);
  return res;
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  return input instanceof URL ? input.href : input.url;
}

function isBffUrl(url: string): boolean {
  if (url.startsWith('/api/')) return true;
  if (typeof window === 'undefined') return false;
  try {
    const parsed = new URL(url, window.location.href);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

function isSuccessEnvelope(value: unknown): value is ApiSuccessResponse<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { success?: unknown }).success === true &&
    'data' in value
  );
}

function json(res: Response, body: unknown): Response {
  const headers = new Headers(res.headers);
  headers.delete('content-length');
  return new Response(JSON.stringify(body ?? null), {
    status: res.status,
    statusText: res.statusText,
    headers,
  });
}

/** A Request object or a stream is used up by the first attempt. */
function resendable(input: RequestInfo | URL, init: RequestInit): boolean {
  const stream = typeof ReadableStream !== 'undefined' && init.body instanceof ReadableStream;
  return !(input instanceof Request) && !stream;
}

async function isCsrfRefusal(res: Response): Promise<boolean> {
  try {
    const payload: unknown = await res.clone().json();
    return isApiErrorResponse(payload) && payload.error.code === CSRF_FAILED;
  } catch {
    return false;
  }
}
