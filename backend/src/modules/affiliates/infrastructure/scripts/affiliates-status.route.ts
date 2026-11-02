/* Moved from gebeya/src/app/api/affiliates/status/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { z } from 'zod';
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { AffiliateError, programsScript } from '#modules/affiliates/infrastructure/scripts/programs.script.js';
import { requestsScript } from '#modules/affiliates/infrastructure/scripts/requests.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

const body = z.object({
  affiliateId: z.string().min(1),
  action: z.enum(['SUSPEND', 'REACTIVATE']),
  reason: z.string().trim().max(1000).optional(),
});

/**
 * /api/affiliates/status — suspending is immediate: no new commissions, and
 * payouts are held. Reactivating releases them again, so it goes through approval.
 */
export function affiliatesStatusRoute(deps: ScriptDeps) {
  const { prisma } = deps;
  const { suspendAffiliate } = programsScript(deps);
  const { affiliateErrorResponse, createAffiliateChangeRequest, requireAffiliateUser } = requestsScript(deps);

  async function POST(req: NextRequest) {
    const auth = await requireAffiliateUser('update');
    if (auth.response) return auth.response;

    try {
      const { affiliateId, action, reason } = body.parse(await req.json());
      if (action === 'SUSPEND') {
        if (!reason) throw new AffiliateError('Give a reason for the suspension.');
        await suspendAffiliate(affiliateId, reason, auth.user.id);
        return NextResponse.json({ success: true });
      }

      const affiliate = await prisma.affiliate.findUnique({ where: { id: affiliateId } });
      if (!affiliate) throw new AffiliateError('Affiliate not found.', 404);
      if (affiliate.status !== 'SUSPENDED') throw new AffiliateError('Only a suspended affiliate can be reactivated.', 409);
      const change = await createAffiliateChangeRequest(auth.user, {
        entityType: 'Affiliate',
        entityId: affiliate.id,
        changeType: 'UPDATE',
        payload: {
          original: { name: affiliate.name, status: 'SUSPENDED', suspendedReason: affiliate.suspendedReason },
          updated: { name: affiliate.name, status: 'ACTIVE', suspendedReason: null },
        },
      });
      return NextResponse.json({ changeId: change.id }, { status: 201 });
    } catch (error) {
      return affiliateErrorResponse(error, 'POST /api/affiliates/status');
    }
  }

  return { POST };
}

export type AffiliatesStatusRoute = ReturnType<typeof affiliatesStatusRoute>;
