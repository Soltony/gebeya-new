/* Moved from gebeya/src/app/api/tg/catalog/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { catalogScript } from '#modules/marketplace/infrastructure/scripts/catalog.script.js';
import { itemImagesScript } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import { TELEGRAM_ORDERABLE_SELLING_OPTIONS } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/tg/catalog — Mini App catalogue. */
export function tgCatalogRoute(deps: ScriptDeps) {
  const { requireTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { listActiveCategories, listActiveMerchants, listCatalogItemsLean } = catalogScript(deps);
  const { itemImageUrl } = itemImagesScript(deps);
  /**
   * GET /api/tg/catalog?search=&categoryId=&merchantId=
   *
   * Only items that can be paid for directly (DIRECT_ONLY and BOTH); BNPL_ONLY
   * items are not listed in Telegram. Kept small on purpose: no photo data, only
   * a URL for each item's first photo (fetched and cached separately).
   */
  async function GET(req: NextRequest) {
    try {
      await requireTelegramUser(req);

      const { searchParams } = new URL(req.url);
      const [items, categories, merchants] = await Promise.all([
        listCatalogItemsLean({
          search: searchParams.get('search')?.slice(0, 100) || '',
          categoryId: searchParams.get('categoryId') || '',
          merchantId: searchParams.get('merchantId') || '',
          sellingOptions: TELEGRAM_ORDERABLE_SELLING_OPTIONS,
        }),
        listActiveCategories({ sellingOptions: TELEGRAM_ORDERABLE_SELLING_OPTIONS }),
        listActiveMerchants(),
      ]);

      return NextResponse.json({
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          // Shown instead of the name in Amharic when the merchant entered one.
          nameAm: item.nameAm,
          price: item.price,
          currency: item.currency,
          discountedPrice: item.discountedPrice,
          bestDiscount: item.bestDiscount,
          // May 404 for items without a photo; the card falls back to a placeholder.
          image: itemImageUrl(item.id, 0, item.updatedAt, 400),
          merchant: item.merchant,
          category: item.category,
          inStock: item.inStock,
        })),
        categories: categories.map((c) => ({ id: c.id, name: c.name })),
        merchants: merchants.map((m) => ({ id: m.id, name: m.name })),
      });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/catalog');
    }
  }

  return { GET };
}

export type TgCatalogRoute = ReturnType<typeof tgCatalogRoute>;
