import { useTranslations } from 'next-intl';
/* Moved from gebeya/src/components/telegram/order-status-badge.tsx; imports adapted to AppCore. */
import { orderStatusCopy } from '@/shared/gebeya/lib/order-status';
import { Pill, type Tone } from '@/features/telegram/components/ui';

const STATUS_TONES: Record<string, Tone> = {
  PENDING_MERCHANT_CONFIRMATION: 'amber',
  ON_DELIVERY: 'blue',
  DELIVERED: 'green',
  CANCELLED: 'red',
};

/** The colour of an order status, readable on Telegram's light and dark themes. */
export function statusTone(status: string): Tone {
  return STATUS_TONES[status] ?? 'neutral';
}

export function OrderStatusBadge({ status }: { status: string }) {
  const tg = useTranslations('gebeya.labels');
  return <Pill tone={statusTone(status)}>{orderStatusCopy(status, tg).label}</Pill>;
}
