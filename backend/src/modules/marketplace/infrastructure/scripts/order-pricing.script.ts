/* Moved from gebeya/src/lib/marketplace/order-pricing.ts (see gebeya-core/infrastructure/script-deps.ts). */
import {
  applyDiscounts,
  type AppliedDiscount,
} from '#modules/marketplace/domain/discount-engine.js';
import {
  LOYALTY_POINTS_DISCOUNT,
  splitPointsDiscount,
} from '#modules/marketplace/domain/points-discount.js';
import { discountsScript } from '#modules/marketplace/infrastructure/scripts/discounts.script.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/**
 * Server-side pricing of a marketplace order: unit price (variant + option
 * deltas), line totals and the bank and merchant discounts (see
 * domain/discount-engine.ts). Shared by the super-app routes (/api/bnpl/orders,
 * /api/bnpl/quote), the Telegram Mini App and the web shop, so every channel
 * charges the same amount for the same basket.
 */

export type OrderLineInput = {
  itemId: string;
  variantId?: string | null;
  quantity?: number;
  optionSelections?: Array<{ optionValueId: string }>;
};

export class OrderPricingError extends Error {}

export type PricedItem = NonNullable<
  Awaited<ReturnType<ReturnType<typeof orderPricingScript>['loadItem']>>
>;

export type PricedOrderLine = {
  itemId: string;
  variantId: string | null;
  quantity: number;
  /** One unit before discounts. */
  unitPrice: number;
  /** After this line's discounts. */
  lineTotal: number;
  discountAmount: number;
  /** What came off this line, and who funds it. */
  discounts: AppliedDiscount[];
  optionSelections: Array<{ optionValueId: string; priceDelta: number }>;
  item: PricedItem;
};

export type PricedOrder = {
  lines: PricedOrderLine[];
  /** Sum of discounted line totals, never below zero. */
  totalAmount: number;
  /** True when any item needs the merchant to confirm stock before delivery. */
  requiresConfirmation: boolean;
};

const toCents = (amount: number) => Math.round(amount * 100);

/**
 * The order with loyalty points taken off as the last step (see
 * domain/points-discount.ts): each line gets a LOYALTY_POINTS bank discount
 * for its share, and the total drops by exactly `discountCents`.
 */
export function withPointsDiscount(
  order: PricedOrder,
  points: { points: number; discountCents: number },
): PricedOrder {
  const shares = splitPointsDiscount(
    order.lines.map((line) => toCents(line.lineTotal)),
    points.discountCents,
    points.points,
  );
  const lines = order.lines.map((line, i) => {
    const share = shares[i]!;
    if (share.cents === 0) return line;
    return {
      ...line,
      lineTotal: (toCents(line.lineTotal) - share.cents) / 100,
      discountAmount: (toCents(line.discountAmount) + share.cents) / 100,
      discounts: [
        ...line.discounts,
        {
          ruleId: LOYALTY_POINTS_DISCOUNT.ruleId,
          scope: LOYALTY_POINTS_DISCOUNT.scope,
          name: LOYALTY_POINTS_DISCOUNT.name,
          type: LOYALTY_POINTS_DISCOUNT.type,
          value: share.points,
          amount: share.cents / 100,
        },
      ],
    };
  });
  return {
    ...order,
    lines,
    totalAmount: (lines.reduce((sum, line) => sum + toCents(line.lineTotal), 0)) / 100,
  };
}

/** Server-side pricing of order lines (stock, variants, discounts). */
export function orderPricingScript(deps: ScriptDeps) {
  const { prisma } = deps;
  const { loadLiveDiscountRules } = discountsScript(deps);
  async function loadItem(itemId: string) {
    // Explicit select: imageUrl/videoUrl hold base64 media and pricing needs neither.
    return prisma.item.findUnique({
      where: { id: itemId },
      select: {
        id: true,
        name: true,
        price: true,
        currency: true,
        status: true,
        sellingOption: true,
        merchantId: true,
        categoryId: true,
        requiresMerchantAvailabilityConfirmation: true,
        trackInventory: true,
        merchant: { select: { id: true, name: true, status: true } },
        variants: true,
        optionGroups: {
          include: { values: { orderBy: { createdAt: 'asc' } } },
          orderBy: { createdAt: 'asc' },
        },
      },
    });
  }

  /**
   * Prices the lines exactly as the order will be stored. Throws
   * OrderPricingError when an item is missing or inactive.
   */
  async function priceOrderItems(lines: OrderLineInput[]): Promise<PricedOrder> {
    let requiresConfirmation = false;
    const priced: PricedOrderLine[] = [];

    for (const orderItem of lines) {
      const item = await loadItem(orderItem.itemId);

      if (!item || item.status !== 'ACTIVE') {
        throw new OrderPricingError(`Item ${orderItem.itemId} not found or inactive`);
      }

      // If any item in the order needs the merchant to confirm stock, the whole
      // order waits for that confirmation before moving to delivery.
      if (item.requiresMerchantAvailabilityConfirmation) {
        requiresConfirmation = true;
      }

      let unitPrice = item.price;

      // Apply variant price if selected
      if (orderItem.variantId) {
        const variant = item.variants.find((v) => v.id === orderItem.variantId);
        if (variant) unitPrice = variant.price;
      }

      // Calculate option price deltas
      let optionDelta = 0;
      const optionSelections: Array<{ optionValueId: string; priceDelta: number }> = [];
      if (orderItem.optionSelections?.length) {
        for (const sel of orderItem.optionSelections) {
          const group = item.optionGroups.find((g) =>
            g.values.some((v) => v.id === sel.optionValueId),
          );
          const value = group?.values.find((v) => v.id === sel.optionValueId);
          if (value) {
            optionDelta += value.priceDelta;
            optionSelections.push({ optionValueId: value.id, priceDelta: value.priceDelta });
          }
        }
      }

      unitPrice += optionDelta;
      const quantity = orderItem.quantity || 1;

      priced.push({
        itemId: orderItem.itemId,
        variantId: orderItem.variantId || null,
        quantity,
        unitPrice,
        lineTotal: unitPrice * quantity,
        discountAmount: 0,
        discounts: [],
        optionSelections,
        item,
      });
    }

    const now = new Date();
    const discounted = applyDiscounts(
      priced.map((line) => ({
        itemId: line.itemId,
        merchantId: line.item.merchantId,
        categoryId: line.item.categoryId,
        quantity: line.quantity,
        unitPrice: line.unitPrice,
      })),
      priced.length ? await loadLiveDiscountRules(now) : [],
      now,
    );
    priced.forEach((line, i) => {
      const result = discounted.lines[i]!;
      line.lineTotal = result.total;
      line.discountAmount = result.discount;
      line.discounts = result.discounts;
    });

    return { lines: priced, totalAmount: discounted.total, requiresConfirmation };
  }

  /** Nested-create payload for Order.orderItems, with each line's discounts as applied. */
  function toOrderItemsCreate(order: PricedOrder) {
    return order.lines.map((line) => ({
      itemId: line.itemId,
      variantId: line.variantId,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      lineTotal: line.lineTotal,
      stockTracked: line.item.trackInventory,
      optionSelections: line.optionSelections.length
        ? { create: line.optionSelections }
        : undefined,
      discounts: line.discounts.length
        ? {
            create: line.discounts.map((d) => ({
              discountRuleId: d.ruleId,
              scope: d.scope,
              name: d.name,
              type: d.type,
              value: d.value,
              amount: d.amount,
            })),
          }
        : undefined,
    }));
  }

  return { priceOrderItems, toOrderItemsCreate, loadItem };
}

export type OrderPricingScript = ReturnType<typeof orderPricingScript>;
