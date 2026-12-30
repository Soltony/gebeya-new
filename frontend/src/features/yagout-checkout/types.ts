/** Mirrors backend/src/modules/yagout-checkout/application/yagout-checkout.ports.ts. */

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
