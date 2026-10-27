/* Moved from gebeya/src/app/api/shop/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { catalogScript } from '#modules/marketplace/infrastructure/scripts/catalog.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/shop — catalogue with categories and merchants. */
export function shopRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { listActiveCategories, listActiveMerchants, listCatalogItems } = catalogScript(deps);
  async function GET(req: NextRequest) {
    try {
      const { searchParams } = new URL(req.url);
      const search = searchParams.get('search') || '';
      const categoryId = searchParams.get('categoryId') || '';
      const merchantId = searchParams.get('merchantId') || '';

      const itemsWithDiscounts = await listCatalogItems({ search, categoryId, merchantId });
      const categories = await listActiveCategories();
      const merchants = await listActiveMerchants();

      return NextResponse.json({ items: itemsWithDiscounts, categories, merchants });
    } catch (error) {
      console.error('Error fetching shop items:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type ShopRoute = ReturnType<typeof shopRoute>;
