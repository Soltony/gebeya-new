import { NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * /api/merchants/options — the merchants a picker may offer (the item screens'
 * merchant choice, the stock filter), with only what those screens read: id,
 * name and whether BNPL is on. A merchant's own users get their merchant (the
 * merchant records themselves, /merchants, are for bank staff), branch staff
 * their branch's, head office every merchant.
 */
export function merchantOptionsRoute(deps: ScriptDeps) {
  const { prisma, console, getUserFromSession } = deps;

  async function GET() {
    const user = await getUserFromSession();
    if (!user || !(user.permissions?.['merchants']?.read || user.permissions?.['branch']?.read)) {
      return NextResponse.json({ error: 'Not authorized' }, { status: 403 });
    }

    try {
      const where = user.merchantId
        ? { id: user.merchantId }
        : user.branchId
          ? { branchId: user.branchId }
          : {};
      const merchants = await prisma.merchant.findMany({
        where,
        select: { id: true, name: true, bnplEnabled: true },
        orderBy: { name: 'asc' },
      });
      return NextResponse.json(merchants);
    } catch (error) {
      console.error('Error fetching merchant options:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}
