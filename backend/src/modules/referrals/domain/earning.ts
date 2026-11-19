import type { ReferralRules } from './referral-rules.js';

/**
 * When a referred order earns, and how much. Pure.
 *
 * An order qualifies when it is DELIVERED and its money is confirmed:
 *   • DIRECT: a completed direct payment (or nothing to pay, which earns
 *     nothing because of the minimum eligible amount);
 *   • BNPL: its loan exists and the disbursement to the merchant succeeded.
 * BNPL instalment repayments are never events: the points belong to the purchase.
 */

export interface OrderFacts {
  status: string;
  paymentType: string;
  /** Order.totalAmount in cents: paid or financed in money, after all discounts and points. */
  totalCents: number;
  /** A COMPLETED direct payment exists for the order. */
  directPaid: boolean;
  /** The order's loan was disbursed to the merchant successfully. */
  bnplDisbursed: boolean;
}

export type Qualification = 'QUALIFIED' | 'WAITING' | 'CANCELLED';

export function qualification(order: OrderFacts): Qualification {
  if (order.status === 'CANCELLED') return 'CANCELLED';
  if (order.status !== 'DELIVERED') return 'WAITING';
  if (order.paymentType === 'BNPL') return order.bnplDisbursed ? 'QUALIFIED' : 'WAITING';
  return order.directPaid || order.totalCents === 0 ? 'QUALIFIED' : 'WAITING';
}

/**
 * What a referred order that has not earned yet waits for, from the same facts
 * as `qualification` (for staff: "Waiting" alone hides whether the order, its
 * money or the earnings job holds it up).
 */
export type WaitingFor =
  /** The order is not delivered yet. */
  | 'DELIVERY'
  /** Delivered, but no completed payment yet (paid directly). */
  | 'PAYMENT'
  /** Delivered on credit, but its loan is not disbursed to the merchant yet. */
  | 'DISBURSEMENT'
  /** Delivered on credit, and the disbursement to the merchant failed. */
  | 'DISBURSEMENT_FAILED'
  /** Nothing: the next earnings run settles it (gives its points, or closes it). */
  | 'EARNINGS_RUN';

export function waitingFor(order: OrderFacts & { disbursementFailed?: boolean }): WaitingFor {
  const state = qualification(order);
  if (state !== 'WAITING') return 'EARNINGS_RUN';
  if (order.status !== 'DELIVERED') return 'DELIVERY';
  if (order.paymentType === 'BNPL')
    return order.disbursementFailed ? 'DISBURSEMENT_FAILED' : 'DISBURSEMENT';
  return 'PAYMENT';
}

/** A delivered order whose money is still not confirmed after this long stops being checked. */
export const UNCONFIRMED_GIVE_UP_DAYS = 60;

export interface CapRooms {
  /** The affiliate's monthly cap and what it already earned this month (Addis Ababa). */
  monthlyCapPoints: number | null;
  monthlyUsed: number;
  /** The program budget and what all affiliates already earned. */
  budgetPoints: number | null;
  budgetUsed: number;
}

export type EarningDecision =
  | { ok: true; points: number; basePoints: number; cappedBy: string | null }
  | { ok: false; reason: string };

/** Points before caps: the reward on the eligible amount, then min and max per order. */
export function rewardPoints(rules: ReferralRules, eligibleCents: number): number {
  const raw =
    rules.reward.type === 'FIXED'
      ? rules.reward.points
      : // points per 100 ETB with 2 decimals, in hundredths: floor(cents × hundredths / (10,000 × 100))
        Math.floor((eligibleCents * Math.round(rules.reward.pointsPer100Etb * 100)) / 1_000_000);
  let points = raw;
  if (rules.minPointsPerOrder != null) points = Math.max(points, rules.minPointsPerOrder);
  if (rules.maxPointsPerOrder != null) points = Math.min(points, rules.maxPointsPerOrder);
  return points;
}

/**
 * The points a qualifying order earns. `rules` are those the order was placed
 * under; `rooms` carry the spending limits in force now.
 */
export function computeEarning(
  rules: ReferralRules,
  eligibleCents: number,
  rooms: CapRooms,
): EarningDecision {
  if (eligibleCents < Math.round(rules.minEligibleAmount * 100))
    return { ok: false, reason: 'Below the minimum amount paid in money' };
  const basePoints = rewardPoints(rules, eligibleCents);
  if (basePoints <= 0) return { ok: false, reason: 'Nothing to earn on this amount' };
  let points = basePoints;
  let cappedBy: string | null = null;
  if (rooms.monthlyCapPoints != null) {
    const room = Math.max(0, rooms.monthlyCapPoints - rooms.monthlyUsed);
    if (points > room) {
      points = room;
      cappedBy = 'Monthly limit per affiliate';
    }
  }
  if (rooms.budgetPoints != null) {
    const room = Math.max(0, rooms.budgetPoints - rooms.budgetUsed);
    if (points > room) {
      points = room;
      cappedBy = 'Program budget';
    }
  }
  if (points <= 0) return { ok: false, reason: `${cappedBy} reached` };
  return { ok: true, points, basePoints, cappedBy };
}

/**
 * After a partial refund: the points the order should keep, worked out again
 * on what is left, never more than it earned. A cap applied at the time keeps
 * applying (the result is at most the earned points).
 */
export function pointsAfterRefund(
  rules: ReferralRules,
  earnedPoints: number,
  remainingEligibleCents: number,
): number {
  if (remainingEligibleCents < Math.round(rules.minEligibleAmount * 100)) return 0;
  return Math.min(earnedPoints, rewardPoints(rules, remainingEligibleCents));
}
