import { cookies } from 'next/headers';
import { z } from 'zod';
import { parseWith, publicApiRoute, readJson } from '@/features/auth/api/api-route';
import { env } from '@/infrastructure/config/env';
import {
  BORROWER_COOKIE,
  borrowerCookieOptions,
  borrowerSessionMaxAge,
  encodeBorrowerSession,
  toBorrowerSession,
  type BorrowerConnection,
} from './borrower-session';

// The backend answers a missing or malformed token with the original message.
const connectBody = z.object({ superAppToken: z.string().max(8192).optional().default('') });

/**
 * POST /api/auth/connect — the mini app's sign-in (gebeya/src/app/loan/connect):
 * the backend validates the super-app token and starts a borrower session,
 * which the BFF keeps in its encrypted cookie. The answer is the original one.
 */
export const connect = publicApiRoute(async ({ req, api }) => {
  const body = await readJson(req, parseWith(connectBody));
  const { data } = await api.post<BorrowerConnection>('/borrower-auth/connect', body);
  const session = toBorrowerSession(data, data.tokens);
  (await cookies()).set(
    BORROWER_COOKIE,
    await encodeBorrowerSession(session, env().AUTH_SECRET),
    borrowerCookieOptions(borrowerSessionMaxAge(session)),
  );
  return {
    data: data.legacy
      ? { borrowerId: data.borrowerId, userId: null, legacy: true }
      : { borrowerId: data.borrowerId, userId: data.userId },
  };
});
