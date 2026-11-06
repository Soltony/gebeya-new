import type { PointsConfig } from './points-config.js';
import {
  centsToDecimalString,
  formatPoints,
  maxPointsForCents,
  pointsValueCents,
  type ExchangeRate,
} from './rate.js';

/**
 * How many points an order may use and what they take off. Pure; every
 * amount is in whole cents and whole points.
 *
 *   maxDiscount = floor(order × maxRedemptionPercent / 100)
 *                 (BNPL: also at most order − the least that must stay
 *                 financed: 1 ETB, or the loan product's minimum loan)
 *   maxPoints   = min(available, the most points worth ≤ maxDiscount)
 *   discount    = floor(points × rate)  — the value of the points used
 */

export type CheckoutPaymentType = 'DIRECT' | 'BNPL';

/** How the order is paid, as stored on the redemption: POINTS when points pay all of it. */
export type RedemptionPaymentType = CheckoutPaymentType | 'POINTS';

/** A BNPL order keeps at least this much (1 ETB) to finance. */
export const BNPL_MIN_FINANCED_CENTS = 100;

export interface RedemptionInput {
  /** The order total after merchant and bank discounts, in cents. */
  orderCents: number;
  availablePoints: number;
  config: PointsConfig;
  paymentType: CheckoutPaymentType;
  /**
   * BNPL: the loan product's minimum loan, in cents. What is left to finance
   * after points may not fall below it (nor below 1 ETB).
   */
  minFinancedCents?: number | null;
}

export interface RedemptionLimits {
  enabled: boolean;
  availablePoints: number;
  /** The fewest points the order can use. */
  minPoints: number;
  /** The most points the order can use (0 when none). */
  maxPoints: number;
  /** What maxPoints take off, in cents. */
  maxDiscountCents: number;
  rate: ExchangeRate;
}

/** The least a BNPL order must keep to finance, in cents (0 for DIRECT). */
export function minFinanced(
  input: Pick<RedemptionInput, 'paymentType' | 'minFinancedCents'>,
): number {
  if (input.paymentType !== 'BNPL') return 0;
  return Math.max(BNPL_MIN_FINANCED_CENTS, Math.ceil(input.minFinancedCents ?? 0));
}

export function redemptionLimits(input: RedemptionInput): RedemptionLimits {
  const { config } = input;
  const rate = { ratePoints: config.ratePoints, rateBirrCents: config.rateBirrCents };
  const orderCents = Math.max(0, Math.trunc(input.orderCents));
  const percentBasisPoints = Math.round(config.maxRedemptionPercent * 100); // 100% = 10000
  let cap = Math.floor((orderCents * percentBasisPoints) / 10_000);
  if (input.paymentType === 'BNPL') cap = Math.min(cap, orderCents - minFinanced(input));
  cap = Math.max(0, cap);
  const maxPoints = Math.max(
    0,
    Math.min(maxPointsForCents(cap, rate), Math.max(0, input.availablePoints)),
  );
  const usable = maxPoints >= config.minRedemptionPoints ? maxPoints : 0;
  return {
    enabled: config.redemptionEnabled,
    availablePoints: input.availablePoints,
    minPoints: config.minRedemptionPoints,
    maxPoints: usable,
    maxDiscountCents: pointsValueCents(usable, rate),
    rate,
  };
}

export type RedemptionRefusal =
  'DISABLED' | 'INVALID' | 'INSUFFICIENT' | 'BELOW_MINIMUM' | 'BELOW_MIN_LOAN' | 'ABOVE_MAXIMUM';

export type RedemptionPlan =
  | { ok: true; points: number; discountCents: number; rate: ExchangeRate }
  | { ok: false; reason: RedemptionRefusal; message: string };

const etb = (cents: number) => `${centsToDecimalString(cents)} ETB`;

/** Checks the points the customer chose for this order and works out the discount. */
export function planRedemption(
  input: RedemptionInput & { requestedPoints: number },
): RedemptionPlan {
  const limits = redemptionLimits(input);
  const points = input.requestedPoints;
  const refuse = (reason: RedemptionRefusal, message: string): RedemptionPlan => ({
    ok: false,
    reason,
    message,
  });
  if (!limits.enabled) return refuse('DISABLED', 'Paying with points is not available right now.');
  if (!Number.isInteger(points) || points <= 0)
    return refuse('INVALID', 'Enter a whole number of points.');
  if (points > input.availablePoints)
    return refuse(
      'INSUFFICIENT',
      `You only have ${formatPoints(Math.max(0, input.availablePoints))}.`,
    );
  if (points < limits.minPoints)
    return refuse('BELOW_MINIMUM', `Use at least ${formatPoints(limits.minPoints)}.`);
  const discountCents = pointsValueCents(points, limits.rate);
  if (discountCents <= 0) return refuse('INVALID', 'These points are worth less than 0.01 ETB.');
  if (points > limits.maxPoints) {
    // BNPL: say so when it is the product's minimum loan that stands in the way.
    const floor = minFinanced(input);
    const left = Math.trunc(input.orderCents) - discountCents;
    if (floor > BNPL_MIN_FINANCED_CENTS && left < floor && left >= 0)
      return refuse(
        'BELOW_MIN_LOAN',
        `With these points the amount to finance would be ${etb(left)}, below this product’s minimum loan of ${etb(floor)}. Use fewer points or pay directly.`,
      );
    return refuse(
      'ABOVE_MAXIMUM',
      limits.maxPoints > 0
        ? `You can use up to ${formatPoints(limits.maxPoints)} on this order.`
        : 'Points can’t be used on this order.',
    );
  }
  return { ok: true, points, discountCents, rate: limits.rate };
}
