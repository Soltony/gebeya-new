import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';

/**
 * A referral code on a marketplace order (implemented by modules/referrals).
 * Checkout asks first, before anything is created, then attaches the code in
 * the order's own database transaction, which re-checks it: the order and its
 * referral stand or fall together. Without a code nothing changes.
 */
export interface CheckoutReferralInput {
  /** The buyer (Order.borrowerId). */
  buyerId: string;
  /** What the buyer typed. */
  code: string;
  paymentType: 'DIRECT' | 'BNPL';
}

/** The code can't be used; `message` is shown to the buyer as it is. */
export class CheckoutReferralRefused extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = 'CheckoutReferralRefused';
  }
}

export interface CheckoutReferrals {
  /** Throws CheckoutReferralRefused when the code can't be used on this order. */
  check(input: CheckoutReferralInput): Promise<{ affiliateName: string }>;
  /** Records the code on the order, in the caller's transaction `db`. Throws CheckoutReferralRefused. */
  attach(input: CheckoutReferralInput & { orderId: string }, db: TransactionHandle): Promise<void>;
}

export const CHECKOUT_REFERRALS = Symbol('CheckoutReferrals');

/** Used where no referral module is wired (tests, scripts): every code is refused. */
export const NO_CHECKOUT_REFERRALS: CheckoutReferrals = {
  check: () =>
    Promise.reject(new CheckoutReferralRefused('Referral codes are not accepted right now.')),
  attach: () =>
    Promise.reject(new CheckoutReferralRefused('Referral codes are not accepted right now.')),
};
