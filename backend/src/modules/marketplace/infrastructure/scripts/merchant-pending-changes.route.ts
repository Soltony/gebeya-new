/* Moved from gebeya/src/app/api/merchants/pending-changes/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/merchants/pending-changes — the merchant portal’s own submitted changes. */
export function merchantPendingChangesRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;
  async function GET() {
    const user = await getUserFromSession();
    // The Merchants pages and the Discounts page (which bank staff open with the Discounts flag).
    if (
      !user ||
      !(user.permissions?.['merchants']?.read || user.permissions?.['discounts']?.read)
    ) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const where: any = {
        entityType: { in: ['MerchantItem', 'MerchantDiscountRule', 'MerchantLocation'] },
        status: { in: ['PENDING', 'REJECTED'] },
        createdById: user.id,
      };

      const changes = await prisma.pendingChange.findMany({
        where,
        select: {
          id: true,
          entityType: true,
          entityId: true,
          changeType: true,
          payload: true,
          status: true,
          rejectionReason: true,
          createdAt: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      return NextResponse.json(
        changes.map((c) => ({
          ...c,
          createdAt: c.createdAt.toISOString(),
        })),
      );
    } catch (error) {
      console.error('Error fetching pending changes:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type MerchantPendingChangesRoute = ReturnType<typeof merchantPendingChangesRoute>;
