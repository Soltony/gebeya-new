import { CSRF_COOKIE, CSRF_HEADER, SESSION_EXPIRED_EVENT } from '@/infrastructure/api/api-fetch';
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
  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = readCookie(CSRF_COOKIE);
    if (csrf) headers.set(CSRF_HEADER, csrf);
  }

  const res = await fetch(input, {
    cache: 'no-store',
    ...init,
    headers,
    credentials: 'same-origin',
  });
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

function readCookie(name: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const match = document.cookie.split('; ').find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : undefined;
}
