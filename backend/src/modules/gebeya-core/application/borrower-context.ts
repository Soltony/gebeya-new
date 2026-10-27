import type { Principal } from '#core/application/security/principal.js';
import { gebeyaError } from './gebeya-error.js';

/** Session user ids of borrowers are namespaced so they never collide with staff ids. */
export const BORROWER_SUBJECT_PREFIX = 'borrower:';

export const borrowerSubject = (phone: string): string => `${BORROWER_SUBJECT_PREFIX}${phone}`;

/**
 * The borrower behind a mini-app request (gebeya/src/lib/miniapp-auth.ts
 * `MiniAppAuthContext`): the phone number is the borrower id; the super-app
 * token stays on the server, in the BorrowerCredentialVault, under the session id.
 */
export interface BorrowerContext {
  borrowerId: string;
  sessionId: string;
  /** The local user with this phone number, when there is one. */
  sessionUserId: string | null;
  /** Development bypass session (ALLOW_MINIAPP_BYPASS): borrower checks are skipped. */
  bypass: boolean;
}

export function toBorrowerContext(principal: Principal): BorrowerContext {
  const borrowerId =
    principal.attributes.borrowerId ??
    (principal.userId.startsWith(BORROWER_SUBJECT_PREFIX)
      ? principal.userId.slice(BORROWER_SUBJECT_PREFIX.length)
      : principal.username);
  return {
    borrowerId,
    sessionId: principal.sessionId,
    sessionUserId: principal.attributes.userId ?? null,
    bypass: principal.attributes.bypass === 'true',
  };
}

/**
 * Least-privilege check of a borrower id sent by the client
 * (`assertBorrowerMatches`): 400 when missing, 403 when it is someone else's.
 * Skipped for the development bypass session, as before.
 */
export function assertBorrowerMatches(
  requestedBorrowerId: string | null | undefined,
  ctx: BorrowerContext,
): void {
  if (ctx.bypass) return;
  if (!requestedBorrowerId) throw gebeyaError(400, 'borrowerId is required');
  if (String(requestedBorrowerId) !== String(ctx.borrowerId)) throw gebeyaError(403, 'Forbidden');
}
