/* Mirrors backend/src/modules/yagout-checkout/domain/checkout.ts. */
/**
 * YagoutPay checkout: the customer pays on YagoutPay's own page and picks the
 * wallet there. How customers and operators see these payments. No server
 * dependencies.
 */

/** DirectPendingPayment.method of a YagoutPay checkout. */
export const YAGOUT_CHECKOUT_METHOD = 'YAGOUT_CHECKOUT';

/** How customers and operators see the method. */
export const YAGOUT_LABEL = 'YagoutPay';

/**
 * YagoutPay's page gives the customer 10 minutes to choose how to pay and 2 more
 * to approve it on their phone. An attempt this recent may still be paid, so no
 * other payment is started for the order meanwhile.
 */
export const CHECKOUT_IN_FLIGHT_SECONDS = 15 * 60;

/** Attempts from when the wallet was chosen on our page keep their wallet's name. */
const WALLET_LABELS: Record<string, string> = {
  telebirr: 'telebirr',
  mpesa: 'M-PESA',
  cbebirr: 'CBE Birr',
  kacha: 'Kacha',
};

/** "YagoutPay", or "M-PESA (YagoutPay)" for an attempt that recorded its wallet. */
export function yagoutMethodLabel(walletType: string | null | undefined): string {
  if (!walletType) return YAGOUT_LABEL;
  return `${WALLET_LABELS[walletType.toLowerCase()] ?? walletType} (${YAGOUT_LABEL})`;
}

/** The hand-off page that posts the customer to YagoutPay. */
export function checkoutPath(transactionRef: string): string {
  return `/pay/yagout/${encodeURIComponent(transactionRef)}`;
}
