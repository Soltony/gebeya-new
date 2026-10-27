/* Moved from gebeya/src/app/api/nib-push/public-key/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { nibPushCallbackAuthScript } from '#modules/nib-push/infrastructure/scripts/callback-auth.script.js';
import { NibPushConfigError } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import { nibPushConfigScript } from '#modules/nib-push/infrastructure/scripts/config.script.js';
import { publicKeyFromPrivate } from '#modules/nib-push/infrastructure/crypto.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/nib-push/public-key — our secp256k1 public key for the bank (basic auth). */
export function nibPushPublicKeyRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { checkCallbackAuth } = nibPushCallbackAuthScript(deps);
  const { getServerPrivateKey } = nibPushConfigScript(deps);
  /**
   * GET /api/nib-push/public-key — our public key for the bank to pull (guide
   * §10.2 Option A), protected by the same Basic auth as the callback. The
   * bank uses it to encrypt callbacks. Body: { publicKey } (base64, uncompressed).
   */
  async function GET(req: NextRequest) {
    const authorized = checkCallbackAuth(req.headers.get('authorization'));
    if (authorized === null)
      return NextResponse.json({ message: 'Not configured.' }, { status: 503 });
    if (!authorized) {
      return NextResponse.json(
        { message: 'Unauthorized.' },
        { status: 401, headers: { 'WWW-Authenticate': 'Basic' } },
      );
    }

    try {
      const privateKey = getServerPrivateKey();
      if (!privateKey) return NextResponse.json({ message: 'Not configured.' }, { status: 503 });
      return NextResponse.json({ publicKey: publicKeyFromPrivate(privateKey) });
    } catch (error) {
      if (error instanceof NibPushConfigError) {
        console.error('[nib-push] NIB_PUSH_SERVER_PRIVATE_KEY is invalid:', error.message);
        return NextResponse.json({ message: 'Not configured.' }, { status: 503 });
      }
      throw error;
    }
  }

  return { GET };
}

export type NibPushPublicKeyRoute = ReturnType<typeof nibPushPublicKeyRoute>;
