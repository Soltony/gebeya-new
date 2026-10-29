import { decode, encode } from 'next-auth/jwt';
import { cookies } from 'next/headers';
import { env } from '@/infrastructure/config/env';
import type { BackendTokens } from '@/shared/types';

/**
 * Web shop sessions. The backend starts one when a one-time code verifies the
 * customer's phone (/shopper-auth/verify) and issues tokens carrying only the
 * SHOPPER role; the BFF keeps them in this encrypted cookie, apart from the
 * staff and borrower sessions, so no kind of session reaches another's routes.
 */
export const SHOPPER_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Host-gebeya.shopper' : 'gebeya.shopper';

export interface ShopperSessionData {
  /** The verified phone number, 251XXXXXXXXX. */
  phone: string;
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshToken: string;
  refreshTokenExpiresAt: number;
  backendSessionId: string;
}

/** What /shopper-auth/verify answers. */
export interface ShopperConnection {
  phone: string;
  tokens: BackendTokens;
}

export function toShopperSession(phone: string, tokens: BackendTokens): ShopperSessionData {
  return {
    phone,
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: Date.parse(tokens.accessTokenExpiresAt),
    refreshToken: tokens.refreshToken,
    refreshTokenExpiresAt: Date.parse(tokens.refreshTokenExpiresAt),
    backendSessionId: tokens.sessionId,
  };
}

/** Seconds until the session can no longer be refreshed (the cookie's lifetime). */
export function shopperSessionMaxAge(data: ShopperSessionData, now = Date.now()): number {
  return Math.max(0, Math.floor((data.refreshTokenExpiresAt - now) / 1000));
}

export const shopperCookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: maxAgeSeconds,
});

export function encodeShopperSession(data: ShopperSessionData, secret: string): Promise<string> {
  return encode({
    token: { shopper: data },
    secret,
    salt: SHOPPER_COOKIE,
    maxAge: shopperSessionMaxAge(data),
  });
}

/** The session in the cookie, or null when absent, unreadable or past its refresh lifetime. */
export async function decodeShopperSession(
  raw: string | undefined,
  secret: string,
  now = Date.now(),
): Promise<ShopperSessionData | null> {
  if (!raw) return null;
  try {
    const token = await decode({ token: raw, secret, salt: SHOPPER_COOKIE });
    const data = (token as { shopper?: ShopperSessionData } | null)?.shopper;
    return data && data.refreshTokenExpiresAt > now ? data : null;
  } catch {
    return null;
  }
}

/** The current request's shopper session (proxy.ts has refreshed its tokens). */
export async function getShopperSession(): Promise<ShopperSessionData | null> {
  const raw = (await cookies()).get(SHOPPER_COOKIE)?.value;
  return decodeShopperSession(raw, env().AUTH_SECRET);
}
