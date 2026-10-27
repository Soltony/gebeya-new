/* Moved from gebeya/src/app/api/bnpl/delivery-agreement/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/bnpl/delivery-agreement — the provider’s active delivery agreement. */
export function deliveryAgreementRoute(deps: ScriptDeps) {
  const { prisma, console } = deps;
  /**
   * GET /api/bnpl/delivery-agreement?providerId=...
   *
   * Borrower-facing endpoint to fetch the active delivery agreement content
   * for a given provider. This mirrors how /api/borrowers/agreements works
   * for the terms & conditions (accessible via mini-app auth, not admin auth).
   */
  async function GET(req: NextRequest) {
    const { searchParams } = new URL(req.url);
    const providerId = searchParams.get('providerId');

    if (!providerId) {
      return NextResponse.json({ error: 'Provider ID is required' }, { status: 400 });
    }

    try {
      const template = await prisma.deliveryAgreementTemplate.findFirst({
        where: { providerId, isActive: true },
        orderBy: { version: 'desc' },
      });

      return NextResponse.json({
        content: template?.content ?? '',
        version: template?.version ?? 0,
      });
    } catch (error) {
      console.error('Error fetching delivery agreement:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type DeliveryAgreementRoute = ReturnType<typeof deliveryAgreementRoute>;
