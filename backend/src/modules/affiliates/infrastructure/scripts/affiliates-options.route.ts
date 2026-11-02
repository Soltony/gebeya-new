/* Moved from gebeya/src/app/api/affiliates/options/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { pointsScript } from '#modules/affiliates/infrastructure/scripts/points.script.js';
import { requestsScript } from '#modules/affiliates/infrastructure/scripts/requests.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** /api/affiliates/options — names for the program builder's filters and the affiliate form. */
export function affiliatesOptionsRoute(deps: ScriptDeps) {
  const { prisma } = deps;
  const { getPointsSettings } = pointsScript(deps);
  const { affiliateErrorResponse, requireAffiliateUser } = requestsScript(deps);

  async function GET() {
    const auth = await requireAffiliateUser('read');
    if (auth.response) return auth.response;

    try {
      const [providers, products, merchants, categories, programs, points] = await Promise.all([
        prisma.loanProvider.findMany({ select: { id: true, name: true }, orderBy: { displayOrder: 'asc' } }),
        prisma.loanProduct.findMany({ select: { id: true, name: true, providerId: true }, orderBy: { name: 'asc' } }),
        prisma.merchant.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        prisma.productCategory.findMany({ select: { id: true, name: true }, orderBy: { name: 'asc' } }),
        prisma.affiliateProgram.findMany({ select: { id: true, name: true, status: true }, orderBy: { name: 'asc' } }),
        getPointsSettings(),
      ]);
      // The point value lets the program builder show what a points reward is worth.
      return NextResponse.json({ providers, products, merchants, categories, programs, pointValue: points.settings.pointValue });
    } catch (error) {
      return affiliateErrorResponse(error, 'GET /api/affiliates/options');
    }
  }

  return { GET };
}

export type AffiliatesOptionsRoute = ReturnType<typeof affiliatesOptionsRoute>;
