/* Moved from gebeya/src/app/api/referral-code/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { z } from 'zod';
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { isBlocked, recordFailedAttempt, resetAttempts } from '#modules/gebeya-core/infrastructure/rate-limiter.js';
import { MiniAppAuthError } from '#modules/gebeya-core/infrastructure/script-session.js';
import { AffiliateError } from '#modules/affiliates/infrastructure/scripts/programs.script.js';
import { referralsScript } from '#modules/affiliates/infrastructure/scripts/referrals.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const body = z.object({ code: z.string().trim().min(1, 'Enter a code').max(40) });

/** /api/referral-code — whether the customer can still enter a referral code, and entering one. */
export function referralCodeRoute(deps: ScriptDeps) {
  const { console, requireMiniAppAuthContext } = deps;
  const { applyReferralCode, getReferralStatus } = referralsScript(deps);

  async function GET() {
    try {
      const ctx = await requireMiniAppAuthContext();
      return NextResponse.json(await getReferralStatus(ctx.borrowerId));
    } catch (error) {
      if (error instanceof MiniAppAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
      console.error('[referral-code] GET failed:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  async function POST(req: NextRequest) {
    let limiterKey: string | null = null;
    try {
      const ctx = await requireMiniAppAuthContext();
      limiterKey = `referral-code:${ctx.borrowerId}`;
      // Slows down guessing other people's codes.
      if (isBlocked(limiterKey)) {
        return NextResponse.json({ error: 'Too many attempts. Please wait a minute and try again.' }, { status: 429 });
      }
      const { code } = body.parse(await req.json());
      const result = await applyReferralCode(ctx.borrowerId, code);
      resetAttempts(limiterKey);
      return NextResponse.json({ success: true, affiliateName: result.affiliateName });
    } catch (error) {
      if (error instanceof MiniAppAuthError) return NextResponse.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) return NextResponse.json({ error: error.issues[0]?.message ?? 'Invalid request' }, { status: 400 });
      if (error instanceof AffiliateError) {
        if (limiterKey) recordFailedAttempt(limiterKey);
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      console.error('[referral-code] POST failed:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET, POST };
}

export type ReferralCodeRoute = ReturnType<typeof referralCodeRoute>;
