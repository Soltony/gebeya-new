import { headers as requestHeaders } from 'next/headers';
import { NextResponse } from 'next/server';
import type { HttpMethod } from '@/infrastructure/api/backend-client';
import { backend } from '@/infrastructure/api/backend';
import { logger } from '@/infrastructure/logging/logger';
import { isApiClientError } from '@/shared/errors/api-client-error';

/**
 * Public URLs that banks, Telegram, USSD gateways and operators call
 * (`/api/payment-callback`, `/api/nib-push/callback`, `/api/telegram/webhook`,
 * `/api/cbs/notifications/credit`, `/api/ussd/*`, ...). They keep the original
 * contract exactly: the request is relayed to the backend endpoint holding the
 * original handler (signed as BFF traffic, the caller's Authorization as
 * `x-forwarded-authorization`), and its status, body and headers come back
 * unchanged — no session, no CSRF (the callers authenticate themselves: the
 * handlers check their tokens, signatures and secrets as before).
 */

export interface RelayOptions<P> {
  /** Backend path; the incoming query string is kept. */
  to: string | ((params: P) => string);
  /** Caller headers the handler reads (besides Authorization). */
  passHeaders?: string[];
  timeoutMs?: number;
}

/** Answer headers the original handlers set and callers rely on. */
const ANSWER_HEADERS = [
  'content-type',
  'cache-control',
  'etag',
  'location',
  'retry-after',
  'www-authenticate',
  'content-disposition',
];
const NO_BODY = new Set([101, 204, 205, 304]);

async function jsonBody(req: Request): Promise<unknown> {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const text = await req.text();
  if (!text.trim()) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    // The original handlers parsed JSON and failed on anything else; so do they now.
    return undefined;
  }
}

/**
 * Marks a route handler whose callers authenticate themselves (gateway and bank
 * callbacks, Telegram initData): it runs without a session and without the CSRF
 * check (they carry no cookies), which the BFF route sweep checks it declares.
 */
export function selfAuthenticated<H extends object>(handler: H): H & { selfAuthenticated: true } {
  return Object.assign(handler, { selfAuthenticated: true as const });
}

export function relayRoute<P = Record<string, string>>(options: RelayOptions<P>) {
  return selfAuthenticated(
    async (req: Request, context: { params: Promise<P> }): Promise<NextResponse> => {
      const h = await requestHeaders();
      const correlationId = h.get('x-correlation-id') ?? crypto.randomUUID();
      const params = (await context.params) ?? ({} as P);
      const url = new URL(req.url);
      const path = typeof options.to === 'string' ? options.to : options.to(params);

      const forwarded: Record<string, string> = {};
      const authorization = req.headers.get('authorization');
      if (authorization) forwarded['x-forwarded-authorization'] = authorization;
      for (const name of options.passHeaders ?? []) {
        const value = req.headers.get(name);
        if (value) forwarded[name] = value;
      }

      try {
        const answer = await backend().requestRaw({
          method: req.method.toUpperCase() as HttpMethod,
          path,
          query: url.searchParams,
          body: await jsonBody(req),
          headers: forwarded,
          timeoutMs: options.timeoutMs ?? 120_000,
          meta: {
            correlationId,
            clientIp:
              h.get('x-real-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? undefined,
            userAgent: h.get('user-agent') ?? undefined,
          },
        });
        const out = new Headers({ 'x-correlation-id': correlationId });
        for (const name of ANSWER_HEADERS) {
          const value = answer.headers.get(name);
          if (value) out.set(name, value);
        }
        return new NextResponse(NO_BODY.has(answer.status) ? null : answer.body, {
          status: answer.status,
          headers: out,
        });
      } catch (error) {
        const status = isApiClientError(error) ? error.status || 502 : 502;
        logger.error({ correlationId, path: url.pathname, err: String(error) }, 'Relay failed');
        return NextResponse.json(
          { error: 'Service temporarily unavailable' },
          { status: status >= 500 ? status : 502, headers: { 'x-correlation-id': correlationId } },
        );
      }
    },
  );
}
