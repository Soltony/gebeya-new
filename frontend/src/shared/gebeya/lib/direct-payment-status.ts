/* Moved from gebeya/src/lib/direct-payment-status.ts; imports adapted to AppCore. */
/**
 * Wording for DirectPendingPayment (order payment) statuses, shared by the
 * Direct Payment report and the Pending Payments page. No server
 * dependencies, so client components can import it.
 */
import type { Translate } from '@/shared/i18n/translate';
import { YAGOUT_CHECKOUT_METHOD, yagoutMethodLabel } from '@/shared/gebeya/lib/yagout-checkout';

type StatusCopy = { label: string; hint: string };

const STATUS_COPY: Record<string, StatusCopy> = {
  PENDING: { label: 'Not confirmed', hint: 'The bank has not confirmed it received the request.' },
  AWAITING_PIN: {
    label: 'Awaiting PIN',
    hint: 'Prompt sent to the customer; no result from the bank yet.',
  },
  PROCESSING: {
    label: 'Needs review',
    hint: 'The bank reported a failure that may still have moved money.',
  },
  FAILED: { label: 'Failed', hint: 'Declined by the customer or rejected by the bank.' },
  COMPLETED: { label: 'Paid', hint: 'Payment confirmed.' },
};

/** YagoutPay checkouts, settled by what YagoutPay answers when it is asked. */
const YAGOUT_STATUS_COPY: Record<string, StatusCopy> = {
  PENDING: {
    label: 'Not confirmed',
    hint: 'YagoutPay has not said how this payment ended (the customer may have left its page). It is asked again for a day. Check the YagoutPay portal before marking it paid.',
  },
  AWAITING_PIN: {
    label: 'At YagoutPay',
    hint: "The customer was sent to YagoutPay's page; no result yet.",
  },
  PROCESSING: { label: 'Needs review', hint: 'YagoutPay reported a result that needs checking.' },
  FAILED: { label: 'Failed', hint: 'Declined, cancelled or not finished in time.' },
};

const GATEWAY_PENDING: StatusCopy = {
  label: 'Pending',
  hint: 'Sent to the super-app gateway; no confirmation yet.',
};

/** With `t` (bound to gebeya.labels), the label and hint in the viewer's language. */
export function directPaymentStatusCopy(
  status: string,
  method?: string | null,
  t?: Translate,
): StatusCopy {
  const normalized = (status || '').toUpperCase();
  const translated = (list: string, key: string, copy: StatusCopy): StatusCopy =>
    t ? { label: t(`${list}.${key}.label`), hint: t(`${list}.${key}.hint`) } : copy;
  const yagoutCopy = method === YAGOUT_CHECKOUT_METHOD ? YAGOUT_STATUS_COPY[normalized] : undefined;
  if (yagoutCopy) return translated('directPaymentYagout', normalized, yagoutCopy);
  if (normalized === 'PENDING' && method !== 'USSD_PUSH')
    return translated('directPayment', 'GATEWAY_PENDING', GATEWAY_PENDING);
  const copy = STATUS_COPY[normalized];
  return copy ? translated('directPayment', normalized, copy) : { label: status, hint: '' };
}

export function directPaymentMethodLabel(
  method: string | null | undefined,
  walletType?: string | null,
  t?: Translate,
): string {
  if (method === 'USSD_PUSH') return t ? t('paymentMethod.USSD_PUSH') : 'USSD push';
  if (method === YAGOUT_CHECKOUT_METHOD) return yagoutMethodLabel(walletType);
  return t ? t('paymentMethod.SUPER_APP') : 'Super app';
}

/** A YagoutPay payment, confirmed by hand with YagoutPay's reference instead of a bank FT. */
export function isYagoutPayment(method: string | null | undefined): boolean {
  return method === YAGOUT_CHECKOUT_METHOD;
}

/** Statuses whose money was never recorded, so an FT from the bank statement may still settle them. */
export const RESOLVABLE_DIRECT_PAYMENT_STATUSES = [
  'PENDING',
  'AWAITING_PIN',
  'PROCESSING',
  'FAILED',
];

export function isResolvableDirectPaymentStatus(status: string | null | undefined): boolean {
  return RESOLVABLE_DIRECT_PAYMENT_STATUSES.includes((status ?? '').toUpperCase());
}

/** Filters of the order-payments view, in display order. */
export const DIRECT_PAYMENT_FILTERS = [
  { key: 'OPEN', label: 'Awaiting confirmation', statuses: ['PENDING', 'AWAITING_PIN'] },
  { key: 'PROCESSING', label: 'Needs review', statuses: ['PROCESSING'] },
  { key: 'FAILED', label: 'Failed', statuses: ['FAILED'] },
  { key: 'COMPLETED', label: 'Paid', statuses: ['COMPLETED'] },
] as const;

export type DirectPaymentFilterKey = (typeof DIRECT_PAYMENT_FILTERS)[number]['key'];

export function directPaymentFilter(key: string | null | undefined) {
  return (
    DIRECT_PAYMENT_FILTERS.find((f) => f.key === (key ?? '').toUpperCase()) ??
    DIRECT_PAYMENT_FILTERS[0]
  );
}
