/**
 * Mobile-money wallets YagoutPay can push a payment request to
 * (pg_details.wallet_type in the YagoutPay integration document), and how
 * customers and operators see them. No server dependencies, so the payment
 * summary and the status wording can use it.
 */

/** DirectPendingPayment.method of a YagoutPay wallet push. */
export const YAGOUT_PUSH_METHOD = 'YAGOUT_PUSH';

/** The wallet_type values the document lists, in the order customers see them. */
export const YAGOUT_WALLETS = ['telebirr', 'mpesa', 'cbebirr', 'kacha'] as const;

const WALLET_LABELS: Record<string, string> = {
  telebirr: 'telebirr',
  mpesa: 'M-PESA',
  cbebirr: 'CBE Birr',
  kacha: 'Kacha',
};

/** wallet_type codes are short lowercase words, e.g. "telebirr". */
export const WALLET_CODE_PATTERN = /^[a-z][a-z0-9_]{1,29}$/;

/**
 * The longest we wait for YagoutPay's answer (YAGOUTPAY_TIMEOUT_SECONDS is
 * capped at this): the API answers once the customer has approved or
 * declined the request on their phone.
 */
export const WALLET_REQUEST_MAX_SECONDS = 210;

/**
 * A request this recent may still be waiting for the customer, so no other
 * payment is started for the order meanwhile. Past it, a request still
 * marked as waiting lost its answer (the process waiting for it stopped).
 */
export const WALLET_REQUEST_IN_FLIGHT_SECONDS = WALLET_REQUEST_MAX_SECONDS + 30;

/** "M-PESA" for "mpesa"; a wallet YagoutPay adds later shows under its code. */
export function walletLabel(wallet: string | null | undefined): string {
  if (!wallet) return 'Mobile wallet';
  return WALLET_LABELS[wallet.toLowerCase()] ?? wallet;
}
