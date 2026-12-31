/** What the public pages show about one payment attempt. */
export interface YagoutCheckoutView {
  /** OPEN: no result yet. REVIEW: an operator is checking the result. */
  state: 'OPEN' | 'PAID' | 'FAILED' | 'REVIEW';
  amount: number;
  orderRef: string;
  merchantName: string;
  /** TELEGRAM or WEB: where the customer goes back to. */
  channel: string;
  /** The order page of a web shop order; Telegram customers go back to the chat. */
  orderPath: string | null;
  /** Why the payment failed. */
  message: string | null;
  /** YagoutPay's page for this payment, while the customer can still pay there. */
  checkoutUrl: string | null;
}

/** A webhook delivery, as it arrived. */
export interface YagoutWebhookDelivery {
  /** The body's exact text: the signature covers it. */
  rawBody: string;
  /** X-YagoutPay-Signature. */
  signature: string;
}

/**
 * HANDLED: the payment stands as YagoutPay says. IGNORED: nothing to do with a
 * payment of ours. NOT_CONFIRMED: YagoutPay did not confirm it when asked, so it
 * should tell us again. NOT_SET_UP: no webhook secret is configured.
 */
export type YagoutWebhookOutcome =
  'HANDLED' | 'IGNORED' | 'BAD_SIGNATURE' | 'NOT_CONFIRMED' | 'NOT_SET_UP';

/**
 * The public side of a YagoutPay checkout. The customer's browser has no session
 * on these pages (a Telegram customer pays in an external browser), and nothing
 * it brings back is believed: YagoutPay itself is asked how the payment stands.
 */
export interface YagoutCheckout {
  /** Null when the reference is no YagoutPay payment attempt. */
  view(transactionRef: string): Promise<YagoutCheckoutView | null>;
  /** The customer is back from YagoutPay; `path` is where to send them next. */
  handleReturn(transactionRef: string): Promise<{ path: string }>;
  handleWebhook(delivery: YagoutWebhookDelivery): Promise<YagoutWebhookOutcome>;
}
export const YAGOUT_CHECKOUT = Symbol('YagoutCheckout');

/** Background check of payments whose customer is no longer waiting on a page. */
export interface YagoutStatusChecker {
  /** How many were asked about, and how many of them changed to what. */
  checkOnce(): Promise<{ asked: number; changed: Record<string, number> }>;
}
export const YAGOUT_STATUS_CHECKER = Symbol('YagoutStatusChecker');

/** Which YagoutPay this server is set up for. */
export interface YagoutMode {
  /** Its sandbox, where no money moves. False on the live address, and when none is set. */
  isSandbox(): boolean;
}
export const YAGOUT_MODE = Symbol('YagoutMode');
