import type { TransactionHandle } from '#modules/gebeya-core/application/transaction-handle.js';

/**
 * Loyalty points spent as a discount at checkout (implemented by
 * modules/points). The discount is the last pricing step, after merchant and
 * bank discounts; the bank funds it (a LOYALTY_POINTS bank discount on the
 * order lines, owed to the merchant through Discount Settlements).
 *
 * Checkout plans the points first (nothing written), prices the order with
 * them, then reserves them in the order's own database transaction, which
 * re-checks the wallet: the order and its points stand or fall together.
 * Afterwards the order's delivery redeems the points and its cancellation
 * releases them; both calls never fail checkout (the points job catches up).
 */
export type CheckoutPointsPaymentType = 'DIRECT' | 'BNPL';

export interface CheckoutPointsOrder {
  /** The buyer (Order.borrowerId), whose wallet pays. */
  customerId: string;
  paymentType: CheckoutPointsPaymentType;
  /** The order total after merchant and bank discounts, in cents. */
  orderCents: number;
  /** BNPL: the loan product's minimum loan in cents (what must stay financed). */
  minFinancedCents?: number | null;
}

export interface CheckoutPointsLimits {
  /** Paying with points is switched on (the approved points settings). */
  enabled: boolean;
  availablePoints: number;
  minPoints: number;
  /** The most points this order can use (0 when none). */
  maxPoints: number;
  /** What maxPoints take off, in cents. */
  maxDiscountCents: number;
  ratePoints: number;
  rateBirrCents: number;
  /** "10 points = 1 ETB". */
  rateText: string;
}

export interface CheckoutPointsPlan {
  points: number;
  /** What the points take off, in cents. */
  discountCents: number;
}

export interface OrderPoints {
  points: number;
  discountCents: number;
  status: 'RESERVED' | 'REDEEMED' | 'RELEASED' | 'REFUNDED';
}

/** The points can't be used as asked; `message` is shown to the buyer as it is. */
export class CheckoutPointsRefused extends Error {
  constructor(
    message: string,
    readonly status = 409,
  ) {
    super(message);
    this.name = 'CheckoutPointsRefused';
  }
}

export interface CheckoutPoints {
  /** What the buyer can use on this order (the quote shows it). */
  limits(order: CheckoutPointsOrder): Promise<CheckoutPointsLimits>;
  /** The discount `points` give on this order. Nothing is written. Throws CheckoutPointsRefused. */
  plan(order: CheckoutPointsOrder & { points: number }): Promise<CheckoutPointsPlan>;
  /**
   * The order an earlier checkout with this request id placed (the app
   * retried), or null. Throws CheckoutPointsRefused when the id belongs to
   * another customer.
   */
  orderOfRequest(customerId: string, requestId: string): Promise<string | null>;
  /**
   * Reserves the planned points for the order, in the caller's transaction
   * `db`. Throws CheckoutPointsRefused when the wallet or the settings no
   * longer give exactly `plan` (the order is rolled back with it).
   */
  reserve(
    order: CheckoutPointsOrder & {
      orderId: string;
      requestId: string;
      plan: CheckoutPointsPlan;
      /** POINTS when the points pay all of it. */
      orderPaymentType: CheckoutPointsPaymentType | 'POINTS';
    },
    db: TransactionHandle,
  ): Promise<void>;
  /** The points used on an order, or null. */
  forOrder(orderId: string): Promise<OrderPoints | null>;
  /** The order was delivered: its reserved points are spent. Never throws. */
  orderDelivered(orderId: string): Promise<void>;
  /** The order was cancelled: its points go back to the wallet. Never throws. */
  orderCancelled(orderId: string, reason: string | null): Promise<void>;
}

export const CHECKOUT_POINTS = Symbol('CheckoutPoints');

/** Used where no points module is wired (tests, scripts): points are never accepted. */
export const NO_CHECKOUT_POINTS: CheckoutPoints = {
  limits: () =>
    Promise.resolve({
      enabled: false,
      availablePoints: 0,
      minPoints: 0,
      maxPoints: 0,
      maxDiscountCents: 0,
      ratePoints: 10,
      rateBirrCents: 100,
      rateText: '10 points = 1 ETB',
    }),
  plan: () =>
    Promise.reject(new CheckoutPointsRefused('Paying with points is not available right now.')),
  orderOfRequest: () => Promise.resolve(null),
  reserve: () =>
    Promise.reject(new CheckoutPointsRefused('Paying with points is not available right now.')),
  forOrder: () => Promise.resolve(null),
  orderDelivered: () => Promise.resolve(),
  orderCancelled: () => Promise.resolve(),
};
