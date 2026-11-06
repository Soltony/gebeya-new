import { allocateCents } from './discount-engine.js';

/**
 * Loyalty points as the last pricing step. Pure; amounts in whole cents.
 *
 * The points discount is bank-funded, so it is stored like a bank discount
 * (an OrderItemDiscount with scope BANK) and Discount Settlements owes it to
 * the merchant; its own type and rule id tell it apart from the bank's
 * discount rules. The discount is spread over the lines in proportion to what
 * they cost after merchant and bank discounts, largest remainder first, so
 * the lines add up exactly; the points are spread the same way.
 */

export const LOYALTY_POINTS_DISCOUNT = {
  /** OrderItemDiscount.discountRuleId (no DiscountRule has this id). */
  ruleId: 'LOYALTY_POINTS',
  type: 'LOYALTY_POINTS',
  scope: 'BANK',
  name: 'Loyalty points',
} as const;

export function isLoyaltyPointsDiscount(d: {
  type?: string | null;
  discountRuleId?: string | null;
  ruleId?: string | null;
}): boolean {
  return (
    d.type === LOYALTY_POINTS_DISCOUNT.type ||
    d.discountRuleId === LOYALTY_POINTS_DISCOUNT.ruleId ||
    d.ruleId === LOYALTY_POINTS_DISCOUNT.ruleId
  );
}

export interface PointsLineShare {
  /** What comes off this line, in cents. */
  cents: number;
  /** The points behind it. */
  points: number;
}

/**
 * Splits `discountCents` (worth `points`) over lines costing `lineCents`
 * (after the other discounts). Throws when the discount exceeds the order.
 */
export function splitPointsDiscount(
  lineCents: readonly number[],
  discountCents: number,
  points: number,
): PointsLineShare[] {
  const total = lineCents.reduce((a, b) => a + b, 0);
  if (!Number.isInteger(discountCents) || discountCents < 0 || discountCents > total)
    throw new RangeError('The points discount must be whole cents within the order total.');
  const cents = allocateCents(discountCents, lineCents);
  // A line that takes no cents takes no points.
  const shares = allocateCents(points, cents);
  return cents.map((c, i) => ({ cents: c, points: shares[i]! }));
}
