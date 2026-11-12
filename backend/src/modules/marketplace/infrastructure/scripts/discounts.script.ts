import { addDays } from 'date-fns';
import { toDiscountRule, type DiscountRule } from '#modules/marketplace/domain/discount-rules.js';
import type { ScriptDeps } from '#modules/gebeya-core/infrastructure/script-deps.js';

/** The DiscountRule columns pricing reads (see domain/discount-rules.ts). */
export const DISCOUNT_PRICING_SELECT = {
  id: true,
  name: true,
  type: true,
  value: true,
  merchantId: true,
  itemId: true,
  categoryId: true,
  merchantIds: true,
  categoryIds: true,
  itemIds: true,
  minQuantity: true,
  minAmount: true,
  maxDiscountAmount: true,
  stackable: true,
  tiers: true,
  startDate: true,
  endDate: true,
  status: true,
} as const;

/** Discount rules for pricing; domain/discount-engine.ts applies them. */
export function discountsScript(deps: ScriptDeps) {
  const { prisma } = deps;

  /**
   * Active rules whose dates may include `now`. The window is a day wider on
   * each side; the engine checks each rule's own days exactly.
   */
  async function loadLiveDiscountRules(now = new Date()): Promise<DiscountRule[]> {
    const rows = await prisma.discountRule.findMany({
      where: {
        status: 'ACTIVE',
        AND: [
          { OR: [{ startDate: null }, { startDate: { lte: addDays(now, 1) } }] },
          { OR: [{ endDate: null }, { endDate: { gte: addDays(now, -1) } }] },
        ],
      },
      select: DISCOUNT_PRICING_SELECT,
    });
    return rows.map(toDiscountRule);
  }

  return { loadLiveDiscountRules };
}

export type DiscountsScript = ReturnType<typeof discountsScript>;
