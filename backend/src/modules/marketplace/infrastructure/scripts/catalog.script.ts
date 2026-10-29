/* Moved from gebeya/src/lib/marketplace/catalog.ts (see gebeya-core/infrastructure/script-deps.ts). */
import { isDiscountActive, pickBestDiscount } from '#modules/marketplace/domain/discount-utils.js';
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
        discountRules: { where: { status: 'ACTIVE' } },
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
        discountRules: { where: { status: 'ACTIVE' } },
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
    price: number;
    merchantId: string;
    categoryId: string | null;
    discountRules: Awaited<ReturnType<typeof prisma.discountRule.findMany>>;
  };

  async function withBestDiscounts<T extends DiscountableItem>(items: T[]) {
    // Also fetch category-level discounts
    const now = new Date();
    const categoryDiscounts = await prisma.discountRule.findMany({
      where: {
        status: 'ACTIVE',
        categoryId: { not: null },
        itemId: null,
      },
    });

    // Merge item-level + category-level discounts and compute best discount
    return items.map((item) => {
      const itemDiscounts = item.discountRules.filter(
        (rule) =>
          isDiscountActive(rule, now) && (!rule.merchantId || rule.merchantId === item.merchantId),
      );
      const catDiscounts = item.categoryId
        ? categoryDiscounts.filter(
            (r) =>
              r.categoryId === item.categoryId &&
              r.minQuantity <= 1 &&
              isDiscountActive(r, now) &&
              (!r.merchantId || r.merchantId === item.merchantId),
          )
        : [];
      const allDiscounts = [...itemDiscounts, ...catDiscounts];

      const selectedDiscount = pickBestDiscount(Number(item.price), allDiscounts);
      const bestDiscount = selectedDiscount
        ? {
            type: String(selectedDiscount.type || '').toUpperCase(),
            value: selectedDiscount.value,
            name: selectedDiscount.name,
          }
        : null;

      const discountedPrice = bestDiscount
        ? Math.max(
            0,
            bestDiscount.type === 'PERCENTAGE'
              ? Number(item.price) - (Number(item.price) * bestDiscount.value) / 100
              : Number(item.price) - bestDiscount.value,
          )
        : null;

      return {
        ...item,
        discountRules: allDiscounts,
        bestDiscount,
        discountedPrice,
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
   * One active item with its variants, option groups and applicable discounts,
   * or null. For a tracked item, `stock.available` maps each combination key
   * (the chosen option value ids, sorted and joined with '|'; '' without
   * attributes) to the units available; a key that is absent has none.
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
        discountRules: { where: { status: 'ACTIVE' } },
      },
    });

    if (!item) return null;

    const now = new Date();
    const itemDiscounts = item.discountRules.filter(
      (r) => isDiscountActive(r, now) && (!r.merchantId || r.merchantId === item.merchantId),
    );

    // Also fetch category-level discounts
    let catDiscounts: any[] = [];
    if (item.categoryId) {
      catDiscounts = await prisma.discountRule.findMany({
        where: {
          status: 'ACTIVE',
          categoryId: item.categoryId,
          itemId: null,
          OR: [{ merchantId: item.merchantId }, { merchantId: null }],
        },
      });
    }

    const allDiscounts = [
      ...itemDiscounts,
      ...catDiscounts.filter((r) => isDiscountActive(r, now)),
    ];

    const selectedDiscount = pickBestDiscount(Number(item.price), allDiscounts);
    const bestDiscount = selectedDiscount
      ? {
          type: String(selectedDiscount.type || '').toUpperCase(),
          value: selectedDiscount.value,
          name: selectedDiscount.name,
        }
      : null;

    const available = item.trackInventory
      ? ((await availabilityFor([item.id])).get(item.id) ?? {})
      : null;
    return {
      ...item,
      discountRules: allDiscounts,
      bestDiscount,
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
    getCatalogItem,
    parseItemImages,
  };
}

export type CatalogScript = ReturnType<typeof catalogScript>;
