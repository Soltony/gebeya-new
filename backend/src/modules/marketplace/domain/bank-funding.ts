import {
  lineState,
  needsAttention,
  OUTSTANDING_STATES,
  sumAmounts,
  type LineState,
  type SettlementStatus,
} from '#modules/discount-settlements/domain/settlement.js';
import { isLoyaltyPointsDiscount } from './points-discount.js';

/**
 * What the bank pays a merchant for an order: its bank discounts and the
 * customer's loyalty points (both OrderItemDiscount rows with scope BANK),
 * paid through Discount Settlements once the order is delivered. Pure; where
 * the money stands follows Discount Settlements' own rule (`lineState`), so
 * the Orders screen and the settlements always agree.
 */

/** A bank-funded discount of an order line. */
export interface BankFundedDiscount {
  id: string;
  scope: string;
  type?: string | null;
  discountRuleId?: string | null;
  amount: number;
}

/** The live settlement a discount is in. */
export interface FundingSettlement {
  reference: string;
  status: SettlementStatus;
  /** The bank's value date (yyyy-mm-dd) and transfer reference, once paid. */
  paidOn: string | null;
  paymentReference: string | null;
}

export interface BankPays {
  /** Everything the bank funds on the order, in ETB. */
  amount: number;
  /** Of which the customer's loyalty points. */
  points: number;
  /**
   * Where it stands. Discounts of one order move together; if they ever
   * differ, the least advanced state is shown (what is still to happen).
   */
  state: LineState;
  /** The settlement of the discounts in that state, if they are in one. */
  settlement: FundingSettlement | null;
  /** In a settlement while the order is no longer delivered (to correct). */
  attention: boolean;
}

/** From not delivered to paid; a cancelled order's discounts cost nothing. */
const PROGRESS: readonly LineState[] = [
  'PENDING_DELIVERY',
  'DUE',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
];

const isBankFunded = (discount: BankFundedDiscount) => discount.scope === 'BANK';

/**
 * What the bank pays for one order, or null when it funds nothing on it.
 * `settlements` maps a discount id to the live settlement holding it.
 */
export function bankPaysOf(
  orderStatus: string,
  discounts: readonly BankFundedDiscount[],
  settlements: ReadonlyMap<string, FundingSettlement>,
): BankPays | null {
  const funded = discounts.filter(isBankFunded);
  if (funded.length === 0) return null;

  const states = funded.map((discount) => {
    const settlement = settlements.get(discount.id) ?? null;
    return {
      settlement,
      state: lineState(settlement?.status ?? null, orderStatus),
      attention: needsAttention(settlement?.status ?? null, orderStatus),
    };
  });
  const open = states.filter((s) => s.state !== 'CANCELLED');
  const first = open.length
    ? open.reduce((a, b) => (PROGRESS.indexOf(b.state) < PROGRESS.indexOf(a.state) ? b : a))
    : null;

  return {
    amount: sumAmounts(funded.map((d) => d.amount)),
    points: sumAmounts(funded.filter(isLoyaltyPointsDiscount).map((d) => d.amount)),
    state: first?.state ?? 'CANCELLED',
    settlement: first?.settlement ?? null,
    attention: states.some((s) => s.attention),
  };
}

/** The bank's money across many orders, for the merchant dashboard. */
export interface BankPaysTotals {
  /** Delivered: owed and not paid yet (due, awaiting approval or approved). */
  toCome: number;
  /** Paid to the merchant. */
  paid: number;
  /** On orders not delivered yet: owed once they are. */
  afterDelivery: number;
}

export function bankPaysTotals(
  orders: readonly { status: string; discounts: readonly BankFundedDiscount[] }[],
  settlements: ReadonlyMap<string, FundingSettlement>,
): BankPaysTotals {
  const toCome: number[] = [];
  const paid: number[] = [];
  const afterDelivery: number[] = [];
  for (const order of orders) {
    for (const discount of order.discounts.filter(isBankFunded)) {
      const state = lineState(settlements.get(discount.id)?.status ?? null, order.status);
      if (state === 'PAID') paid.push(discount.amount);
      else if (OUTSTANDING_STATES.includes(state)) toCome.push(discount.amount);
      else if (state === 'PENDING_DELIVERY') afterDelivery.push(discount.amount);
    }
  }
  return {
    toCome: sumAmounts(toCome),
    paid: sumAmounts(paid),
    afterDelivery: sumAmounts(afterDelivery),
  };
}
