/* Moved from gebeya/src/lib/direct-payment-status.ts; imports adapted to AppCore. */
/**
 * Wording for DirectPendingPayment (order payment) statuses, shared by the
 * Direct Payment report and the Pending Payments page. No server
 * dependencies, so client components can import it.
 */
import { walletLabel, YAGOUT_PUSH_METHOD } from '@/shared/gebeya/lib/wallets';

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

/** YagoutPay wallet pushes: the answer to the request is the only result there is. */
const WALLET_STATUS_COPY: Record<string, StatusCopy> = {
  PENDING: {
    label: 'Not confirmed',
    hint: 'YagoutPay gave no result. Check the YagoutPay portal before marking it paid.',
  },
  AWAITING_PIN: {
    label: 'Awaiting approval',
    hint: "Request sent to the customer's wallet; waiting for YagoutPay's answer.",
  },
  PROCESSING: { label: 'Needs review', hint: 'YagoutPay reported a result that needs checking.' },
  FAILED: { label: 'Failed', hint: 'Declined by the customer or rejected by YagoutPay.' },
};

const GATEWAY_PENDING: StatusCopy = {
  label: 'Pending',
  hint: 'Sent to the super-app gateway; no confirmation yet.',
};

export function directPaymentStatusCopy(status: string, method?: string | null): StatusCopy {
  const normalized = (status || '').toUpperCase();
  const walletCopy = method === YAGOUT_PUSH_METHOD ? WALLET_STATUS_COPY[normalized] : undefined;
  if (walletCopy) return walletCopy;
  if (normalized === 'PENDING' && method !== 'USSD_PUSH') return GATEWAY_PENDING;
  return STATUS_COPY[normalized] ?? { label: status, hint: '' };
}

export function directPaymentMethodLabel(
  method: string | null | undefined,
  walletType?: string | null,
): string {
  if (method === 'USSD_PUSH') return 'USSD push';
  if (method === YAGOUT_PUSH_METHOD) return `${walletLabel(walletType)} (YagoutPay)`;
  return 'Super app';
}

/** A YagoutPay wallet payment, confirmed by hand with YagoutPay's reference instead of a bank FT. */
export function isWalletPayment(method: string | null | undefined): boolean {
  return method === YAGOUT_PUSH_METHOD;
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
