import type { SettlementStatus } from '#modules/discount-settlements/domain/settlement.js';

/**
 * Merchant payouts: what NIB pays merchants for the orders their customers paid
 * on YagoutPay. That money lands in NIB's own YagoutPay wallet; every other
 * direct payment goes straight to the merchant's account. Pure rules, no I/O.
 *
 * A YagoutPay payment is, in turn:
 *
 *   PENDING_DELIVERY ──order delivered──► DUE ──prepared──► PENDING_APPROVAL
 *                                          ▲                    │ approved
 *                                          │ voided             ▼
 *                                          └──────────────── APPROVED ──transfer recorded──► PAID
 *
 * or REFUND, when the money is the customer's again: the order was cancelled,
 * or it was paid twice.
 *
 * A payout is one transfer to one merchant: every due payment made up to a
 * cut-off day, in full (what YagoutPay charges is NIB's cost). It goes through
 * the same steps as a discount settlement: a second person approves it, the
 * business team transfers the money outside this application and records the
 * bank's reference. Voiding it before that makes its payments due again, so the
 * next payout takes them. A payment is in one live payout at most (a unique
 * index), so the merchant is never paid twice for it.
 */

export {
  SETTLEMENT_STATUSES as PAYOUT_STATUSES,
  SETTLEMENT_STATUS_LABELS as PAYOUT_STATUS_LABELS,
  type SettlementStatus as PayoutStatus,
} from '#modules/discount-settlements/domain/settlement.js';

export const PAYMENT_STATES = [
  'PENDING_DELIVERY',
  'DUE',
  'PENDING_APPROVAL',
  'APPROVED',
  'PAID',
  'REFUND',
] as const;
export type PaymentState = (typeof PAYMENT_STATES)[number];

/** Owed to the merchant and not paid yet. */
export const OUTSTANDING_STATES: readonly PaymentState[] = ['DUE', 'PENDING_APPROVAL', 'APPROVED'];

/** How the Excel files name the states. */
export const PAYMENT_STATE_LABELS: Record<PaymentState, string> = {
  PENDING_DELIVERY: 'Not delivered yet',
  DUE: 'Due',
  PENDING_APPROVAL: 'Awaiting approval',
  APPROVED: 'Approved, to pay',
  PAID: 'Paid',
  REFUND: 'Back to the customer',
};

/**
 * Why the merchant is not owed a payment. PAID_TWICE: the order was already paid
 * for by another payment, which is the one the merchant gets.
 */
export type NotOwedReason = 'NOT_DELIVERED' | 'ORDER_CANCELLED' | 'PAID_TWICE';

/** Payments in a payout that the merchant is not owed, by reason. */
export interface NotOwedPayments {
  reason: NotOwedReason;
  /** Their orders' references, e.g. #4F9K2Q. */
  orders: string[];
}

/** The payments of a payout that keep it from going ahead; none when it is in order. */
export function notOwedPayments(
  lines: ReadonlyArray<{ orderRef: string; notOwed: NotOwedReason | null }>,
): NotOwedPayments[] {
  const orders = new Map<NotOwedReason, string[]>();
  for (const { orderRef, notOwed } of lines)
    if (notOwed) orders.set(notOwed, [...(orders.get(notOwed) ?? []), orderRef]);
  return [...orders].map(([reason, refs]) => ({ reason, orders: refs }));
}

const BECAUSE: Record<NotOwedReason, [one: string, many: string]> = {
  NOT_DELIVERED: ['is not delivered', 'are not delivered'],
  ORDER_CANCELLED: ['was cancelled', 'were cancelled'],
  PAID_TWICE: ['was paid twice', 'were paid twice'],
};
const MOST_NAMED = 5;

/** The same in words, with what to do about it. */
export function notOwedMessage(
  problems: readonly NotOwedPayments[],
  status: SettlementStatus,
): string {
  const what = problems.map(({ reason, orders }) => {
    const [one, many] = BECAUSE[reason];
    if (orders.length === 1) return `Order ${orders[0]} ${one}.`;
    const more = orders.length - MOST_NAMED;
    const named = orders.slice(0, MOST_NAMED).join(', ') + (more > 0 ? ` and ${more} more` : '');
    return `Orders ${named} ${many}.`;
  });
  return [
    ...what,
    status === 'PAID'
      ? 'The merchant was paid for this all the same: recover the money.'
      : 'The merchant is not owed this: void the payout and prepare it again.',
  ].join(' ');
}
