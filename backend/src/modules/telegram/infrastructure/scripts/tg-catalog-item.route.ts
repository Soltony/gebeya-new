/* Moved from gebeya/src/app/api/tg/catalog/[id]/route.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { type NextRequest, NextResponse } from '#modules/gebeya-core/infrastructure/route-script.js';
import { telegramAuthScript } from '#modules/telegram/infrastructure/scripts/auth.script.js';
import { catalogScript } from '#modules/marketplace/infrastructure/scripts/catalog.script.js';
import { itemImagesScript } from '#modules/marketplace/infrastructure/scripts/item-images.script.js';
import { telegramOrdersScript } from '#modules/telegram/infrastructure/scripts/orders.script.js';
import { telegramConfigScript } from '#modules/telegram/infrastructure/scripts/config.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** GET /api/tg/catalog/:id — Mini App item. */
export function tgCatalogItemRoute(deps: ScriptDeps) {
  const { requireTelegramUser, telegramErrorResponse } = telegramAuthScript(deps);
  const { getCatalogItem, parseItemImages } = catalogScript(deps);
  const { itemImageUrl } = itemImagesScript(deps);
  const { isTelegramOrderable } = telegramOrdersScript(deps);
  const { buildMiniAppDeepLink } = telegramConfigScript(deps);
  /**
   * GET /api/tg/catalog/:id
   *
   * BNPL_ONLY items are not sold in Telegram, so they 404 here as well (e.g. an
   * old share link), matching their absence from the catalog.
   */
  async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
      await requireTelegramUser(req);

      const { id } = await params;
      const item = await getCatalogItem(id);
      if (!item || item.merchant.status !== 'ACTIVE' || !isTelegramOrderable(item)) {
        return NextResponse.json(
          { error: 'This item is not available in Telegram.' },
          { status: 404 },
        );
      }

      return NextResponse.json({
        id: item.id,
        name: item.name,
        description: item.description,
        // Shown instead of the English ones in Amharic when the merchant entered them.
        nameAm: item.nameAm,
        descriptionAm: item.descriptionAm,
        price: item.price,
        currency: item.currency,
        // URLs, not the stored base64 data, so photos are resized and cached.
        images: parseItemImages(item.imageUrl).map((_, index) => ({
          large: itemImageUrl(item.id, index, item.updatedAt, 960),
          thumb: itemImageUrl(item.id, index, item.updatedAt, 200),
        })),
        merchant: { id: item.merchant.id, name: item.merchant.name },
        category: item.category,
        bestDiscount: item.bestDiscount,
        // Discounts covering the item and their conditions (e.g. buy 3, spend 5,000).
        offers: item.offers,
        optionGroups: item.optionGroups
          .filter((g) => g.values.length > 0)
          .map((g) => ({
            id: g.id,
            name: g.name,
            values: g.values.map((v) => ({ id: v.id, label: v.label, priceDelta: v.priceDelta })),
          })),
        requiresMerchantConfirmation: item.requiresMerchantAvailabilityConfirmation,
        // Tracked items: units available per combination key (see getCatalogItem).
        stock: item.stock,
        inStock: item.inStock,
        shareLink: buildMiniAppDeepLink(`item_${item.id}`),
      });
    } catch (error) {
      return telegramErrorResponse(error, 'api/tg/catalog/[id]');
    }
  }

  return { GET };
}

export type TgCatalogItemRoute = ReturnType<typeof tgCatalogItemRoute>;
