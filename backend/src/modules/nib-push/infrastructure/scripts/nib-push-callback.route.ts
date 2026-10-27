/* Moved from gebeya/src/app/api/nib-push/callback/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import {
  after,
  type NextRequest,
  NextResponse,
} from '#modules/gebeya-core/infrastructure/route-script.js';
import { nibPushCallbackAuthScript } from '#modules/nib-push/infrastructure/scripts/callback-auth.script.js';
import { pushPaymentsScript } from '#modules/nib-push/infrastructure/scripts/push-payments.script.js';
import { telegramNotificationsScript } from '#modules/telegram/infrastructure/scripts/notifications.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/nib-push/callback — the bank reports a USSD push payment result. */
export function nibPushCallbackRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { checkCallbackAuth, describeAuthorization } = nibPushCallbackAuthScript(deps);
  const { handlePushCallback } = pushPaymentsScript(deps);
  const { notifyTelegramPaymentUpdate } = telegramNotificationsScript(deps);
  /**
   * POST /api/nib-push/callback — the callback URL (resultUrl) registered with
   * the bank (guide §7, §10.1). It cannot be sent per request: the transfer
   * schema rejects a resultUrl field.
   *
   * Result of a NIB USSD push, posted by the bank once the transaction reaches
   * a terminal state. Body: { payload, pubkey, cksum, salt, tag } — the result
   * itself is encrypted (see src/lib/nib-push/crypto.ts).
   *
   * The bank proves who it is with the Basic credentials we gave it (§10.1),
   * or, before it has them, by encrypting with its own key (see handlePushCallback).
   * 200 processed (also for duplicates), 401 neither proof, 400 checksum or
   * decryption failure, 404 unknown reference.
   */
  async function POST(req: NextRequest) {
    const authorization = req.headers.get('authorization');
    const authenticated = checkCallbackAuth(authorization) === true;
    if (!authenticated) {
      // Enough to tell a missing header from a wrong password, never the password itself.
      console.warn('[nib-push] callback without valid Basic auth', {
        ...describeAuthorization(authorization),
        contentType: req.headers.get('content-type'),
        ip: req.headers.get('x-forwarded-for'),
      });
    }
    const body = await req.json().catch(() => null);
    try {
      const result = await handlePushCallback(body, { authenticated });
      if (result.transition) {
        const transition = result.transition;
        after(() => notifyTelegramPaymentUpdate(transition));
      }
      const headers: Record<string, string> =
        result.status === 401 ? { 'WWW-Authenticate': 'Basic' } : {};
      return NextResponse.json({ message: result.message }, { status: result.status, headers });
    } catch (error) {
      // 5xx so the bank redelivers the callback.
      console.error('[nib-push] callback processing failed', error);
      return NextResponse.json({ message: 'Internal processing error.' }, { status: 500 });
    }
  }

  return { POST };
}

export type NibPushCallbackRoute = ReturnType<typeof nibPushCallbackRoute>;
