/* Mirrors backend/src/modules/yagout-push/domain/wallets.ts. */
/**
 * Mobile-money wallets YagoutPay can push a payment request to, and how
 * customers and operators see them. No server dependencies.
 */

/** DirectPendingPayment.method of a YagoutPay wallet push. */
export const YAGOUT_PUSH_METHOD = 'YAGOUT_PUSH';

const WALLET_LABELS: Record<string, string> = {
  telebirr: 'telebirr',
  mpesa: 'M-PESA',
  cbebirr: 'CBE Birr',
  kacha: 'Kacha',
};

/**
 * The longest the backend waits for YagoutPay's answer; a request this
 * recent (plus a margin) may still be waiting for the customer.
 */
export const WALLET_REQUEST_MAX_SECONDS = 210;
export const WALLET_REQUEST_IN_FLIGHT_SECONDS = WALLET_REQUEST_MAX_SECONDS + 30;

/** "M-PESA" for "mpesa"; a wallet YagoutPay adds later shows under its code. */
export function walletLabel(wallet: string | null | undefined): string {
  if (!wallet) return 'Mobile wallet';
  return WALLET_LABELS[wallet.toLowerCase()] ?? wallet;
}
