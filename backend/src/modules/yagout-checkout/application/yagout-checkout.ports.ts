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

/** The form fields YagoutPay's page posts back, each encrypted but me_id. */
export interface YagoutReturnFields {
  /** "success" or "failure", from the URL: a hint, the decrypted result decides. */
  outcome: string;
  txn_response?: string;
  me_id?: string;
  pg_details?: string;
  txn_details?: string;
  other_details?: string;
  fraud_details?: string;
}

export interface YagoutClientDetails {
  ipAddress?: string;
  userAgent?: string;
}

/**
 * The public side of a YagoutPay checkout: the customer's browser has no
 * session on either page (a Telegram customer pays in an external browser), and
 * YagoutPay's return is unauthenticated: it counts only if it decrypts.
 */
export interface YagoutCheckout {
  /** Null when the reference is no YagoutPay payment attempt. */
  view(transactionRef: string): Promise<YagoutCheckoutView | null>;
  /** Records a return from YagoutPay; `path` is where to send the customer next. */
  handleReturn(fields: YagoutReturnFields, client: YagoutClientDetails): Promise<{ path: string }>;
}
export const YAGOUT_CHECKOUT = Symbol('YagoutCheckout');
