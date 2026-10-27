/* Moved from gebeya/src/app/api/shop/[id]/route.ts — the logic is unchanged (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { catalogScript } from '#modules/marketplace/infrastructure/scripts/catalog.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/shop/:id — one catalogue item. */
export function shopItemRoute(deps: ScriptDeps) {
  const { console } = deps;
  const { getCatalogItem } = catalogScript(deps);
  async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      const { id } = await params;
      const item = await getCatalogItem(id);

      if (!item) return NextResponse.json({ error: 'Item not found' }, { status: 404 });

      return NextResponse.json(item);
    } catch (error) {
      console.error('Error fetching item:', error);
      return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
    }
  }

  return { GET };
}

export type ShopItemRoute = ReturnType<typeof shopItemRoute>;
