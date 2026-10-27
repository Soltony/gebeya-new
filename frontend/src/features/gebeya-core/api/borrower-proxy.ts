import { NextResponse, type NextRequest } from 'next/server';
import { appConfig } from '@/infrastructure/config/app.config';
import type { RequestMeta } from '@/infrastructure/api/backend-client';
import { backend } from '@/infrastructure/api/backend';
import { logger } from '@/infrastructure/logging/logger';
import {
  BORROWER_COOKIE,
  borrowerCookieOptions,
  borrowerSessionMaxAge,
  decodeBorrowerSession,
  encodeBorrowerSession,
  toBorrowerSession,
  type BorrowerConnection,
  type BorrowerSessionData,
} from './borrower-session';
import { borrowerNeedsRefresh, refreshBorrowerSession } from './borrower-session-refresh';
import { BORROWER_CONNECT_PATH } from './zones';

/** The borrower session of a proxied request (see proxy.ts). */
export interface BorrowerOutcome {
  data: BorrowerSessionData | null;
  /** A new cookie value (refreshed or started), forwarded and set on the response. */
  cookie: string | null;
  /** The session ended: the cookie is removed. */
  clear: boolean;
  /** ALLOW_MINIAPP_BYPASS is on but the backend refused a bypass session. */
  bypassRefused?: boolean;
}

/**
 * Gebeya's ALLOW_MINIAPP_BYPASS (development only): mini-app pages open without
 * the super app, as DEV_BORROWER_ID. As in the original, the frontend follows the
 * flag; the backend decides, and refuses unless its own bypass is on and it does
 * not run in production (so `next start` works locally).
 */
export const miniAppBypass = () => process.env.ALLOW_MINIAPP_BYPASS === 'true';

/** A refusal is remembered briefly, so a refused bypass is not asked for on every request. */
const REFUSAL_TTL_MS = 60_000;
let refusedUntil = 0;

async function devSession(meta: RequestMeta): Promise<BorrowerSessionData | null> {
  if (Date.now() < refusedUntil) return null;
  try {
    const { data } = await backend().post<BorrowerConnection>(
      '/borrower-auth/dev-connect',
      undefined,
      {
        meta,
      },
    );
    logger.warn({ borrowerId: data.borrowerId }, 'Mini-app bypass session (development only)');
    return toBorrowerSession(data, data.tokens);
  } catch (error) {
    refusedUntil = Date.now() + REFUSAL_TTL_MS;
    logger.warn({ err: String(error) }, 'Mini-app bypass refused by the backend');
    return null;
  }
}

/** Reads the borrower cookie, refreshing its tokens before they expire. */
export async function resolveBorrowerSession(
  req: NextRequest,
  meta: RequestMeta,
  secret: string,
): Promise<BorrowerOutcome> {
  const raw = req.cookies.get(BORROWER_COOKIE)?.value;
  let data = await decodeBorrowerSession(raw, secret);
  const outcome: BorrowerOutcome = { data, cookie: null, clear: !!raw && !data };

  if (!data && miniAppBypass()) {
    data = await devSession(meta);
    if (data) return { data, cookie: await encodeBorrowerSession(data, secret), clear: false };
    return { ...outcome, bypassRefused: true };
  }
  if (!data || !borrowerNeedsRefresh(data, appConfig.auth.refreshLeewaySeconds)) return outcome;

  try {
    const refreshed = await refreshBorrowerSession(data, meta);
    if (!refreshed) return { data: null, cookie: null, clear: true };
    return {
      data: refreshed,
      cookie: await encodeBorrowerSession(refreshed, secret),
      clear: false,
    };
  } catch {
    return outcome; // transient: the current access token is still valid for the leeway window
  }
}

/**
 * No borrower session: the API answers 401 (as the original middleware), pages go to
 * connect (told when the bypass was refused, so connect does not send them back).
 */
export function borrowerSignInRequired(
  req: NextRequest,
  correlationId: string,
  outcome?: BorrowerOutcome,
): NextResponse {
  const connect = new URL(BORROWER_CONNECT_PATH, req.url);
  if (outcome?.bypassRefused) connect.searchParams.set('bypass', 'refused');
  const res = req.nextUrl.pathname.startsWith('/api/')
    ? NextResponse.json(
        {
          success: false,
          error: { code: 'UNAUTHENTICATED', message: 'Not authenticated' },
          correlationId,
          timestamp: new Date().toISOString(),
        },
        { status: 401 },
      )
    : NextResponse.redirect(connect);
  res.headers.set('x-correlation-id', correlationId);
  return res;
}

/** The request's cookie header with the borrower cookie replaced (or removed). */
export function withBorrowerCookie(cookieHeader: string, outcome: BorrowerOutcome): string {
  if (!outcome.cookie && !outcome.clear) return cookieHeader;
  const kept = cookieHeader.split(/;\s*/).filter((c) => c && !c.startsWith(`${BORROWER_COOKIE}=`));
  if (outcome.cookie) kept.push(`${BORROWER_COOKIE}=${outcome.cookie}`);
  return kept.join('; ');
}

export function writeBorrowerCookie(res: NextResponse, outcome: BorrowerOutcome): void {
  if (outcome.cookie && outcome.data) {
    res.cookies.set(
      BORROWER_COOKIE,
      outcome.cookie,
      borrowerCookieOptions(borrowerSessionMaxAge(outcome.data)),
    );
  } else if (outcome.clear) {
    res.cookies.delete(BORROWER_COOKIE);
  }
}
