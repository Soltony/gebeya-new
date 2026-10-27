import { decode, encode } from 'next-auth/jwt';
import { cookies } from 'next/headers';
import { env } from '@/infrastructure/config/env';
import type { BackendTokens } from '@/shared/types';

/**
 * Borrower (mini app) sessions — replaces Gebeya's `session` cookie, which
 * carried the super-app token to the browser. The backend validates the
 * super-app token once (/borrower-auth/connect) and issues tokens with only the
 * BORROWER role; the BFF keeps them in this encrypted cookie, apart from the
 * staff session, so neither kind of session reaches the other's routes.
 */
export const BORROWER_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Host-gebeya.borrower' : 'gebeya.borrower';

export interface BorrowerSessionData {
  borrowerId: string;
  /** The staff user with the borrower's phone number, if any (original "userId"). */
  userId: string | null;
  accessToken: string;
  accessTokenExpiresAt: number;
  refreshToken: string;
  refreshTokenExpiresAt: number;
  backendSessionId: string;
}

/** What /borrower-auth/connect and /dev-connect answer. */
export interface BorrowerConnection {
  borrowerId: string;
  userId: string | null;
  legacy: boolean;
  tokens: BackendTokens;
}

export function toBorrowerSession(
  identity: { borrowerId: string; userId: string | null },
  tokens: BackendTokens,
): BorrowerSessionData {
  return {
    borrowerId: identity.borrowerId,
    userId: identity.userId,
    accessToken: tokens.accessToken,
    accessTokenExpiresAt: Date.parse(tokens.accessTokenExpiresAt),
    refreshToken: tokens.refreshToken,
    refreshTokenExpiresAt: Date.parse(tokens.refreshTokenExpiresAt),
    backendSessionId: tokens.sessionId,
  };
}

/** Seconds until the session can no longer be refreshed (the cookie's lifetime). */
export function borrowerSessionMaxAge(data: BorrowerSessionData, now = Date.now()): number {
  return Math.max(0, Math.floor((data.refreshTokenExpiresAt - now) / 1000));
}

export const borrowerCookieOptions = (maxAgeSeconds: number) => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: maxAgeSeconds,
});

export function encodeBorrowerSession(data: BorrowerSessionData, secret: string): Promise<string> {
  return encode({
    token: { borrower: data },
    secret,
    salt: BORROWER_COOKIE,
    maxAge: borrowerSessionMaxAge(data),
  });
}

/** The session in the cookie, or null when absent, unreadable or past its refresh lifetime. */
export async function decodeBorrowerSession(
  raw: string | undefined,
  secret: string,
  now = Date.now(),
): Promise<BorrowerSessionData | null> {
  if (!raw) return null;
  try {
    const token = await decode({ token: raw, secret, salt: BORROWER_COOKIE });
    const data = (token as { borrower?: BorrowerSessionData } | null)?.borrower;
    return data && data.refreshTokenExpiresAt > now ? data : null;
  } catch {
    return null;
  }
}

/** The current request's borrower session (proxy.ts has refreshed its tokens). */
export async function getBorrowerSession(): Promise<BorrowerSessionData | null> {
  const raw = (await cookies()).get(BORROWER_COOKIE)?.value;
  return decodeBorrowerSession(raw, env().AUTH_SECRET);
}
