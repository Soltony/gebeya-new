/* Mirrors backend/src/modules/yagout-checkout/domain/checkout.ts (kept equal by its frontend-copies.spec.ts). */
/**
 * YagoutPay checkout: the customer pays on YagoutPay's own page and picks the
 * wallet or bank there. How customers and operators see these payments. No
 * server dependencies, so the payment summary and the status wording can use it.
 */

/** DirectPendingPayment.method of a YagoutPay checkout. */
export const YAGOUT_CHECKOUT_METHOD = 'YAGOUT_CHECKOUT';

/** How customers and operators see the method. */
export const YAGOUT_LABEL = 'YagoutPay';

/** The same on YagoutPay's sandbox, where no money moves and every payment succeeds. */
export const YAGOUT_SANDBOX_LABEL = 'YagoutPay (test)';

/**
 * YagoutPay ends a session nobody paid after about 10 minutes, and a wallet may
 * take a little longer to confirm. No other payment is started for the order
 * while an attempt this recent has no result: it may still be paid. Past it, an
 * attempt without a result is no longer waited for on the customer's screen
 * (YagoutPay is still asked about it).
 */
export const CHECKOUT_IN_FLIGHT_SECONDS = 15 * 60;

/**
 * What the customer paid with, by YagoutPay's code (letters and digits only, so
 * "CBE-MB" and "cbe_mb" are one). Codes it adds later are shown as it sends them.
 */
const PAID_WITH_LABELS: Record<string, string> = {
  TELEBIRR: 'telebirr',
  MPESA: 'M-PESA',
  CBEMB: 'CBE Mobile Banking',
  CBEBIRR: 'CBE Birr',
  KACHA: 'Kacha',
  DASHENSUPERAPP: 'Dashen Super App',
  MASTERCARD: 'Mastercard',
};

/** What the customer paid with, e.g. "telebirr"; null while YagoutPay has not said. */
export function paidWithLabel(walletType: string | null | undefined): string | null {
  if (!walletType) return null;
  const code = walletType.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return PAID_WITH_LABELS[code] ?? walletType;
}

/** "YagoutPay", or "telebirr (YagoutPay)" once YagoutPay said what the customer paid with. */
export function yagoutMethodLabel(walletType: string | null | undefined): string {
  const paidWith = paidWithLabel(walletType);
  return paidWith ? `${paidWith} (${YAGOUT_LABEL})` : YAGOUT_LABEL;
}

/** Whether an address is YagoutPay's: https, on yagoutpay.com or a host under it. */
export function isYagoutUrl(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && /(^|\.)yagoutpay\.com$/.test(url.hostname) && !url.username;
}

/** Our link that takes the customer to YagoutPay's page (on the BFF). */
export function checkoutPath(transactionRef: string): string {
  return `/pay/yagout/${encodeURIComponent(transactionRef)}`;
}

/** The public page that says how a payment ended, for customers with no order page to return to. */
export function checkoutResultPath(transactionRef?: string): string {
  const query = transactionRef ? `?ref=${encodeURIComponent(transactionRef)}` : '';
  return `/pay/yagout/result${query}`;
}
