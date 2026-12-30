/**
 * The events YagoutPay posts to our webhook when a payment changes. An event is
 * only a reason to look: the payment is settled from the session's status, so
 * nothing but the reference is taken from here.
 */

export type YagoutEvent = {
  /** e.g. payment.succeeded, checkout.cancelled, refund.succeeded. */
  type: string;
  /** Our reference (requestId), when the event is about a checkout. */
  transactionRef: string | null;
};

/** Events after which a checkout session may have a new status. */
export function isCheckoutEvent(type: string): boolean {
  return type.startsWith('payment.') || type.startsWith('checkout.');
}

/** Events that say the session was paid. */
export function isPaidEvent(type: string): boolean {
  return type === 'payment.succeeded' || type === 'checkout.completed';
}

/** The event in a delivery's body; null when it is not one. */
export function readEvent(rawBody: string): YagoutEvent | null {
  let body: unknown;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (!body || typeof body !== 'object') return null;
  const { type, data } = body as { type?: unknown; data?: unknown };
  if (typeof type !== 'string' || !type) return null;
  const requestId =
    data && typeof data === 'object' ? (data as { requestId?: unknown }).requestId : null;
  return { type, transactionRef: typeof requestId === 'string' && requestId ? requestId : null };
}
