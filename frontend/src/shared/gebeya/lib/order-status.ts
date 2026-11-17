/* Moved from gebeya/src/lib/marketplace/order-status.ts; imports adapted to AppCore. */
import type { Translate } from '@/shared/i18n/translate';
/**
 * Customer-facing wording for order statuses. Safe to import from client
 * components (no server dependencies).
 */

export type OrderStatus =
  'PENDING_MERCHANT_CONFIRMATION' | 'ON_DELIVERY' | 'DELIVERED' | 'CANCELLED';

type StatusCopy = { label: string; description: string; emoji: string };

const STATUS_COPY: Record<OrderStatus, StatusCopy> = {
  PENDING_MERCHANT_CONFIRMATION: {
    label: 'Waiting for merchant',
    description: 'The merchant is confirming your items are available.',
    emoji: '🕒',
  },
  ON_DELIVERY: {
    label: 'On the way',
    description: 'The merchant has confirmed your order and is arranging delivery.',
    emoji: '🚚',
  },
  DELIVERED: {
    label: 'Delivered',
    description: 'Your order has been delivered.',
    emoji: '✅',
  },
  CANCELLED: {
    label: 'Cancelled',
    description: 'This order was cancelled.',
    emoji: '✖️',
  },
};

/** With `t` (bound to gebeya.labels), the label and description in the viewer's language. */
export function orderStatusCopy(status: string, t?: Translate): StatusCopy {
  const copy = STATUS_COPY[status as OrderStatus];
  if (!copy) return { label: status, description: '', emoji: 'ℹ️' };
  if (!t) return copy;
  return {
    ...copy,
    label: t(`orderStatus.${status}.label`),
    description: t(`orderStatus.${status}.description`),
  };
}

/** Statuses in which the customer may still cancel. */
export const CUSTOMER_CANCELLABLE_STATUSES: OrderStatus[] = [
  'PENDING_MERCHANT_CONFIRMATION',
  'ON_DELIVERY',
];

/** Short reference shown to customers and merchants, e.g. #4F9K2Q. */
export function orderRef(orderId: string): string {
  return `#${orderId.slice(-6).toUpperCase()}`;
}

export function formatEtb(amount: number): string {
  return `${new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount)} ETB`;
}

/** Where a customer placed the order (Order.channel), as staff screens name it. */
export function orderChannelLabel(channel: string | null | undefined, t?: Translate): string {
  const key = channel === 'TELEGRAM' ? 'TELEGRAM' : channel === 'WEB' ? 'WEB' : 'SUPER_APP';
  if (t) return t(`orderChannel.${key}`);
  return { TELEGRAM: 'Telegram', WEB: 'Website', SUPER_APP: 'Super app' }[key];
}
