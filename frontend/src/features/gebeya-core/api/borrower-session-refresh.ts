import type { RequestMeta } from '@/infrastructure/api/backend-client';
import { backend } from '@/infrastructure/api/backend';
import { logger } from '@/infrastructure/logging/logger';
import { isApiClientError } from '@/shared/errors/api-client-error';
import type { BackendTokens } from '@/shared/types';
import { toBorrowerSession, type BorrowerSessionData } from './borrower-session';

/**
 * Rotates a borrower session's tokens shortly before the access token expires
 * (proxy.ts, as for staff sessions). Concurrent requests carrying the same
 * refresh token share one call, so the backend never sees it twice.
 */
const inflight = new Map<
  string,
  { promise: Promise<BorrowerSessionData | null>; expires: number }
>();

export function borrowerNeedsRefresh(
  data: BorrowerSessionData,
  leewaySeconds: number,
  now = Date.now(),
): boolean {
  return data.accessTokenExpiresAt - now < leewaySeconds * 1000;
}

/** The refreshed session, or null when the backend ended it. Transient failures throw. */
export function refreshBorrowerSession(
  data: BorrowerSessionData,
  meta: RequestMeta,
): Promise<BorrowerSessionData | null> {
  const now = Date.now();
  for (const [key, entry] of inflight) if (entry.expires < now) inflight.delete(key);
  const existing = inflight.get(data.refreshToken);
  if (existing) return existing.promise;

  const promise = (async () => {
    try {
      const { data: tokens } = await backend().post<BackendTokens>(
        '/borrower-auth/token/refresh',
        { refreshToken: data.refreshToken },
        { meta },
      );
      return toBorrowerSession(data, tokens);
    } catch (error) {
      if (isApiClientError(error) && error.endsSession) {
        logger.warn(
          { correlationId: meta.correlationId, code: error.code },
          'Borrower session ended by backend during refresh',
        );
        return null;
      }
      logger.warn(
        { correlationId: meta.correlationId, err: String(error) },
        'Borrower session refresh failed (transient)',
      );
      throw error;
    }
  })();

  inflight.set(data.refreshToken, { promise, expires: now + 30_000 });
  return promise;
}
