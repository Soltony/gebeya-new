import type { NextRequest, NextResponse } from 'next/server';
import type { RequestMeta } from '@/infrastructure/api/backend-client';
import { backend } from '@/infrastructure/api/backend';
import { appConfig } from '@/infrastructure/config/app.config';
import { logger } from '@/infrastructure/logging/logger';
import { isApiClientError } from '@/shared/errors/api-client-error';
import type { BackendTokens } from '@/shared/types';
import {
  SHOPPER_COOKIE,
  decodeShopperSession,
  encodeShopperSession,
  shopperCookieOptions,
  shopperSessionMaxAge,
  toShopperSession,
  type ShopperSessionData,
} from './shopper-session';

/** The shopper session of a proxied web shop request (see proxy.ts). */
export interface ShopperOutcome {
  data: ShopperSessionData | null;
  /** A refreshed cookie value, forwarded and set on the response. */
  cookie: string | null;
  /** The session ended: the cookie is removed. */
  clear: boolean;
}

/** Concurrent requests carrying the same refresh token share one refresh. */
const inflight = new Map<
  string,
  { promise: Promise<ShopperSessionData | null>; expires: number }
>();

/** The refreshed session, or null when the backend ended it. Transient failures throw. */
function refreshShopperSession(
  data: ShopperSessionData,
  meta: RequestMeta,
): Promise<ShopperSessionData | null> {
  const now = Date.now();
  for (const [key, entry] of inflight) if (entry.expires < now) inflight.delete(key);
  const existing = inflight.get(data.refreshToken);
  if (existing) return existing.promise;

  const promise = (async () => {
    try {
      const { data: tokens } = await backend().post<BackendTokens>(
        '/shopper-auth/token/refresh',
        { refreshToken: data.refreshToken },
        { meta },
      );
      return toShopperSession(data.phone, tokens);
    } catch (error) {
      if (isApiClientError(error) && error.endsSession) {
        logger.info(
          { correlationId: meta.correlationId, code: error.code },
          'Shopper session ended',
        );
        return null;
      }
      throw error;
    }
  })();
  inflight.set(data.refreshToken, { promise, expires: now + 30_000 });
  return promise;
}

/** Reads the shopper cookie, refreshing its tokens shortly before they expire. */
export async function resolveShopperSession(
  req: NextRequest,
  meta: RequestMeta,
  secret: string,
): Promise<ShopperOutcome> {
  const raw = req.cookies.get(SHOPPER_COOKIE)?.value;
  const data = await decodeShopperSession(raw, secret);
  const outcome: ShopperOutcome = { data, cookie: null, clear: !!raw && !data };
  const leewayMs = appConfig.auth.refreshLeewaySeconds * 1000;
  if (!data || data.accessTokenExpiresAt - Date.now() >= leewayMs) return outcome;

  try {
    const refreshed = await refreshShopperSession(data, meta);
    if (!refreshed) return { data: null, cookie: null, clear: true };
    return { data: refreshed, cookie: await encodeShopperSession(refreshed, secret), clear: false };
  } catch (error) {
    logger.warn(
      { correlationId: meta.correlationId, err: String(error) },
      'Shopper refresh failed',
    );
    return outcome; // transient: the current access token is still valid for the leeway window
  }
}

/** The request's cookie header with the shopper cookie replaced (or removed). */
export function withShopperCookie(cookieHeader: string, outcome: ShopperOutcome): string {
  if (!outcome.cookie && !outcome.clear) return cookieHeader;
  const kept = cookieHeader.split(/;\s*/).filter((c) => c && !c.startsWith(`${SHOPPER_COOKIE}=`));
  if (outcome.cookie) kept.push(`${SHOPPER_COOKIE}=${outcome.cookie}`);
  return kept.join('; ');
}

export function writeShopperCookie(res: NextResponse, outcome: ShopperOutcome): void {
  if (outcome.cookie && outcome.data) {
    res.cookies.set(
      SHOPPER_COOKIE,
      outcome.cookie,
      shopperCookieOptions(shopperSessionMaxAge(outcome.data)),
    );
  } else if (outcome.clear) {
    res.cookies.delete(SHOPPER_COOKIE);
  }
}
