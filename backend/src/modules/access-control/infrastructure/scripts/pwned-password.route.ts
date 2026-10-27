/* Moved from gebeya/src/app/api/utils/pwned-password/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import crypto from 'node:crypto';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** POST /api/utils/pwned-password — whether a password appears in known breaches (k-anonymity). */
export function pwnedPasswordRoute(deps: ScriptDeps) {
  const { console, fetch } = deps;
  async function POST(req: NextRequest) {
    try {
      const body = await req.json();
      const { password } = body || {};
      if (!password || typeof password !== 'string') {
        return NextResponse.json({ error: 'password required' }, { status: 400 });
      }

      const sha1 = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
      const prefix = sha1.slice(0, 5);
      const suffix = sha1.slice(5);

      const res = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`);
      if (!res.ok) {
        // If the external API fails, don't block signup; treat as not pwned
        return NextResponse.json({ pwned: false });
      }

      const text = await res.text();
      const found = text.split('\n').some((line) => line.split(':')[0] === suffix);
      return NextResponse.json({ pwned: Boolean(found) });
    } catch (err) {
      console.error('pwned-password check failed', err);
      return NextResponse.json({ pwned: false });
    }
  }

  return { POST };
}

export type PwnedPasswordRoute = ReturnType<typeof pwnedPasswordRoute>;
