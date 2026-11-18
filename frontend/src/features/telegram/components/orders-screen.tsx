'use client';

/* Moved from gebeya/src/components/telegram/orders-screen.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { itemName } from '@/shared/i18n/bilingual';
import {
  CircleX,
  Clock,
  Loader2,
  Package,
  PackageCheck,
  Phone,
  RefreshCw,
  Truck,
} from 'lucide-react';
import { formatEtb, orderRef } from '@/shared/gebeya/lib/order-status';
import { TgApiError, useTelegram } from '@/features/telegram/components/telegram-provider';
import { useBackButton } from '@/features/telegram/components/use-telegram-buttons';
import { TgTabs } from '@/features/telegram/components/tg-tabs';
import { OrderStatusBadge, statusTone } from '@/features/telegram/components/order-status-badge';
import {
  EmptyState,
  Pill,
  Section,
  shortDate,
  Skeleton,
  ToneIcon,
} from '@/features/telegram/components/ui';
import type { CustomerOrder } from '@/features/telegram/components/types';

const ACTIVE_STATUSES = ['PENDING_MERCHANT_CONFIRMATION', 'ON_DELIVERY'];

export function OrdersScreen() {
  const t = useTranslations('telegram.ordersScreen');
  const { api, me, linkPhone } = useTelegram();
  const [orders, setOrders] = useState<CustomerOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linking, setLinking] = useState(false);

  useBackButton(null);

  const load = useCallback(() => {
    if (!me?.phoneLinked) return;
    setError(null);
    api<{ orders: CustomerOrder[] }>('/api/tg/orders')
      .then(({ orders }) => {
        setOrders(orders);
        setError(null);
      })
      .catch((e) => setError(e instanceof TgApiError ? e.message : t('couldNotLoadYour')));
  }, [api, me?.phoneLinked, t]);

  useEffect(load, [load]);

  const startLink = async () => {
    setLinking(true);
    try {
      await linkPhone();
    } finally {
      setLinking(false);
    }
  };

  const active = orders?.filter((o) => ACTIVE_STATUSES.includes(o.status)) ?? [];
  const past = orders?.filter((o) => !ACTIVE_STATUSES.includes(o.status)) ?? [];

  return (
    <div>
      <header className="px-4 pb-3 pt-5">
        <h1 className="text-[26px] font-bold leading-tight">{t('myOrders')}</h1>
        {me?.phoneLinked && me.phoneMasked ? (
          <p className="tg-hint mt-0.5 text-[13px]">
            {t('ordersFor', { phoneMasked: me.phoneMasked })}
          </p>
        ) : null}
      </header>

      <div className="space-y-5 px-3">
        {!me?.phoneLinked ? (
          <div className="tg-section">
            <EmptyState
              icon={<Phone className="h-7 w-7" />}
              title={t('linkYourPhoneNumber')}
              text={t('yourOrdersAreKept')}
              action={
                <button
                  type="button"
                  className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold"
                  onClick={startLink}
                  disabled={linking}
                >
                  {linking ? <Loader2 className="h-5 w-5 animate-spin" /> : t('sharePhoneNumber')}
                </button>
              }
            />
          </div>
        ) : error ? (
          <EmptyState
            tone="red"
            icon={<RefreshCw className="h-7 w-7" />}
            title={t('couldnTLoadYour')}
            text={error}
            action={
              <button
                type="button"
                onClick={load}
                className="tg-primary-button tg-pressable h-11 w-full rounded-xl text-[15px] font-semibold"
              >
                {t('tryAgain')}
              </button>
            }
          />
        ) : !orders ? (
          <div className="tg-section tg-divide">
            {Array.from({ length: 3 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 p-4">
                <Skeleton className="h-10 w-10 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-3/5" />
                  <Skeleton className="h-3 w-2/5" />
                </div>
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<Package className="h-7 w-7" />}
            title={t('noOrdersYet')}
            text={t('whenYouOrderSomething')}
            action={
              <Link
                href="/tg"
                className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold"
              >
                {t('startShopping')}
              </Link>
            }
          />
        ) : (
          <>
            {active.length > 0 && (
              <Section title={t('inProgress', { length: active.length })} bodyClassName="tg-divide">
                {active.map((order) => (
                  <OrderRow key={order.id} order={order} />
                ))}
              </Section>
            )}
            {past.length > 0 && (
              <Section title={t('pastOrders')} bodyClassName="tg-divide">
                {past.map((order) => (
                  <OrderRow key={order.id} order={order} />
                ))}
              </Section>
            )}
          </>
        )}
      </div>

      <TgTabs />
    </div>
  );
}

const STATUS_ICONS: Record<string, typeof Clock> = {
  PENDING_MERCHANT_CONFIRMATION: Clock,
  ON_DELIVERY: Truck,
  DELIVERED: PackageCheck,
  CANCELLED: CircleX,
};

function OrderRow({ order }: { order: CustomerOrder }) {
  const t = useTranslations('telegram.ordersScreen');
  const locale = useLocale();
  const Icon = STATUS_ICONS[order.status] ?? Package;
  const [first, ...rest] = order.orderItems;
  const firstName = first ? itemName(first.item, locale) : '';
  const title = first
    ? first.quantity > 1
      ? t('quantityTimesName', { quantity: first.quantity, name: firstName })
      : firstName
    : t('orderRef', { ref: orderRef(order.id) });
  const { payment } = order;
  const paymentDue = order.status === 'ON_DELIVERY' && payment.state === 'UNPAID' && payment.canPay;
  const confirming = payment.state === 'AWAITING_PIN' || payment.state === 'PROCESSING';

  return (
    <Link href={`/tg/orders/${order.id}`} className="tg-pressable flex items-start gap-3 p-3.5">
      <ToneIcon tone={statusTone(order.status)} className="h-10 w-10">
        <Icon className="h-5 w-5" />
      </ToneIcon>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-3">
          <p className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight">
            {title}
            {rest.length > 0 ? (
              <span className="tg-hint font-normal"> {t('more', { length: rest.length })}</span>
            ) : null}
          </p>
          <span className="shrink-0 text-[15px] font-semibold tabular-nums">
            {formatEtb(order.totalAmount)}
          </span>
        </div>
        <p className="tg-hint mt-0.5 truncate text-[13px]">
          {orderRef(order.id)} · {order.merchant?.name ?? t('shop')} ·{' '}
          {shortDate(order.createdAt, locale)}
        </p>
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <OrderStatusBadge status={order.status} />
          {paymentDue ? <Pill tone="brand">{t('paymentDue')}</Pill> : null}
          {confirming ? <Pill tone="amber">{t('confirmingPayment')}</Pill> : null}
          {payment.state === 'PAID' ? <Pill tone="green">{t('paid')}</Pill> : null}
        </div>
      </div>
    </Link>
  );
}
