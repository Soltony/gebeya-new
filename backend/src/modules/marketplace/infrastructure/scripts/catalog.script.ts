/* Moved from gebeya/src/lib/marketplace/catalog.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { offersFor, unitDiscount } from '#modules/marketplace/domain/discount-engine.js';
import { discountsScript } from '#modules/marketplace/infrastructure/scripts/discounts.script.js';
import { stockScript } from '#modules/marketplace/infrastructure/scripts/stock.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Marketplace catalog reads shared by the super-app shop (/api/shop) and the
 * Telegram Mini App (/api/tg/catalog).
 */

export type CatalogFilters = {
  search?: string;
  categoryId?: string;
  merchantId?: string;
  /** Restrict to these Item.sellingOption values (e.g. the Telegram shop hides BNPL_ONLY). */
  sellingOptions?: string[];
};

/** Marketplace catalogue (items, variants, prices with discounts). */
export function catalogScript(deps: ScriptDeps) {
  const { prisma } = deps;
  const { availabilityFor } = stockScript(deps);
  const { loadLiveDiscountRules } = discountsScript(deps);
  function buildCatalogWhere({
    search = '',
    categoryId = '',
    merchantId = '',
    sellingOptions,
  }: CatalogFilters) {
    const where: any = { status: 'ACTIVE', merchant: { status: 'ACTIVE' } };

    if (search) {
      where.OR = [
        { name: { contains: search } },
        { description: { contains: search } },
        { nameAm: { contains: search } },
        { descriptionAm: { contains: search } },
        { merchant: { name: { contains: search } } },
      ];
    }
    if (categoryId) where.categoryId = categoryId;
    if (merchantId) where.merchantId = merchantId;
    if (sellingOptions?.length) where.sellingOption = { in: sellingOptions };
    return where;
  }

  /** Catalog items with full columns (photos and video as stored). Used by the super-app shop. */
  async function listCatalogItems(filters: CatalogFilters) {
    const items = await prisma.item.findMany({
      where: buildCatalogWhere(filters),
      include: {
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        variants: { where: { status: 'ACTIVE' } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return withStockFlags(await withBestDiscounts(items));
  }

  /**
   * Catalog items without the large columns (imageUrl, videoUrl, description),
   * which hold base64 media. Photos are served separately; see item-images.ts.
   */
  async function listCatalogItemsLean(filters: CatalogFilters) {
    const items = await prisma.item.findMany({
      where: buildCatalogWhere(filters),
      select: {
        id: true,
        name: true,
        nameAm: true,
        price: true,
        currency: true,
        sellingOption: true,
        merchantId: true,
        categoryId: true,
        trackInventory: true,
        createdAt: true,
        updatedAt: true,
        merchant: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        // Option groups a buyer must answer (the web shop adds the others to the cart in one tap).
        _count: {
          select: {
            optionGroups: { where: { status: 'ACTIVE', values: { some: { status: 'ACTIVE' } } } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    return withStockFlags(await withBestDiscounts(items));
  }

  /** `inStock`: untracked items always are; tracked ones while any combination is available. */
  async function withStockFlags<T extends { id: string; trackInventory: boolean }>(items: T[]) {
    const availability = await availabilityFor(
      items.filter((item) => item.trackInventory).map((item) => item.id),
    );
    return items.map((item) => ({
      ...item,
      inStock:
        !item.trackInventory || Object.values(availability.get(item.id) ?? {}).some((n) => n > 0),
    }));
  }

  type DiscountableItem = {
    id: string;
    price: number;
    merchantId: string;
    categoryId: string | null;
  };

  /**
   * One unit of each item as the order would price it on its own: discounts
   * with conditions one unit does not meet are left out (item pages list them
   * as offers).
   */
  async function withBestDiscounts<T extends DiscountableItem>(items: T[]) {
    const now = new Date();
    const rules = items.length ? await loadLiveDiscountRules(now) : [];
    return items.map((item) => {
      const unit = unitDiscount(
        { itemId: item.id, merchantId: item.merchantId, categoryId: item.categoryId },
        Number(item.price),
        rules,
        now,
      );
      return {
        ...item,
        bestDiscount: unit?.bestDiscount ?? null,
        discountedPrice: unit?.discountedPrice ?? null,
      };
    });
  }

  /**
   * Active categories. With `sellingOptions`, only categories that contain at
   * least one listable item sold that way, so a shop never offers an empty category.
   */
  function listActiveCategories(options: { sellingOptions?: string[] } = {}) {
    return prisma.productCategory.findMany({
      where: {
        status: 'ACTIVE',
        ...(options.sellingOptions?.length
          ? { items: { some: buildCatalogWhere({ sellingOptions: options.sellingOptions }) } }
          : {}),
      },
      orderBy: { name: 'asc' },
    });
  }

  function listActiveMerchants() {
    return prisma.merchant.findMany({
      where: { status: 'ACTIVE' },
      select: { id: true, name: true, iconUrl: true, bnplEnabled: true },
      orderBy: { name: 'asc' },
    });
  }

  /**
   * Active merchants without their logo (Merchant.iconUrl holds it as base64):
   * `hasLogo` says whether one is stored, for a photo URL to serve it from
   * (item-images.ts). With `sellingOptions`, only merchants with at least one
   * listable item sold that way, so a shop never offers an empty shelf.
   */
  async function listActiveMerchantsLean(options: { sellingOptions?: string[] } = {}) {
    const where: any = {
      status: 'ACTIVE',
      ...(options.sellingOptions?.length
        ? { items: { some: buildCatalogWhere({ sellingOptions: options.sellingOptions }) } }
        : {}),
    };
    const [merchants, withLogo] = await Promise.all([
      prisma.merchant.findMany({
        where,
        select: { id: true, name: true, updatedAt: true },
        orderBy: { name: 'asc' },
      }),
      // iconUrl is a TEXT column: SQL Server compares it only with IS NULL.
      prisma.merchant.findMany({
        where: { ...where, iconUrl: { not: null } },
        select: { id: true },
      }),
    ]);
    const logos = new Set(withLogo.map((m) => m.id));
    return merchants.map((m) => ({ ...m, hasLogo: logos.has(m.id) }));
  }

  /**
   * One active item with its variants, option groups and discounts, or null:
   * `bestDiscount` / `discountedPrice` for one unit at the base price, and
   * `offers`, every discount that covers the item with the conditions to meet
   * (quotes give the exact price of a basket). For a tracked item,
   * `stock.available` maps each combination key (the chosen option value ids,
   * sorted and joined with '|'; '' without attributes) to the units
   * available; a key that is absent has none.
   */
  async function getCatalogItem(id: string) {
    const item = await prisma.item.findUnique({
      where: { id, status: 'ACTIVE' },
      include: {
        merchant: { select: { id: true, name: true, status: true, bnplEnabled: true } },
        category: { select: { id: true, name: true } },
        variants: { where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } },
        optionGroups: {
          where: { status: 'ACTIVE' },
          include: { values: { where: { status: 'ACTIVE' } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!item) return null;

    const now = new Date();
    const rules = await loadLiveDiscountRules(now);
    const target = { itemId: item.id, merchantId: item.merchantId, categoryId: item.categoryId };
    const unit = unitDiscount(target, Number(item.price), rules, now);

    const available = item.trackInventory
      ? ((await availabilityFor([item.id])).get(item.id) ?? {})
      : null;
    return {
      ...item,
      bestDiscount: unit?.bestDiscount ?? null,
      discountedPrice: unit?.discountedPrice ?? null,
      offers: offersFor(target, rules, now),
      stock: available ? { available } : null,
      inStock: !available || Object.values(available).some((n) => n > 0),
    };
  }

  /**
   * Image URLs are stored either as a single URL or as a JSON array string.
   */
  function parseItemImages(imageUrl: string | null | undefined): string[] {
    if (!imageUrl) return [];
    const trimmed = imageUrl.trim();
    if (trimmed.startsWith('[')) {
      try {
        const arr = JSON.parse(trimmed);
        if (Array.isArray(arr)) return arr.filter((s: any) => typeof s === 'string' && s);
      } catch {
        /* ignore */
      }
    }
    if (trimmed) return [trimmed];
    return [];
  }

  return {
    buildCatalogWhere,
    listCatalogItems,
    listCatalogItemsLean,
    listActiveCategories,
    listActiveMerchants,
    listActiveMerchantsLean,
    getCatalogItem,
    parseItemImages,
  };
}

export type CatalogScript = ReturnType<typeof catalogScript>;
