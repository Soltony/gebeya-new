/** Mirrors backend/src/modules/yagout-checkout/application/yagout-checkout.ports.ts. */

/** The signed form the customer's browser posts to YagoutPay's checkout page. */
export interface YagoutCheckoutForm {
  postUrl: string;
  fields: { me_id: string; merchant_request: string; hash: string };
}

/** What the public hand-off and result pages show about one payment attempt. */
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
  /** YagoutPay's reason, when the payment failed. */
  message: string | null;
  /** Present while the customer can still pay this attempt. */
  form: YagoutCheckoutForm | null;
}
