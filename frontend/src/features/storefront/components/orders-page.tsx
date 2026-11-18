'use client';

import { ChevronRight, Package, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { itemName } from '@/shared/i18n/bilingual';
import { cn } from '@/shared/lib/cn';
import { useOrderNews, useOrders, useShopper } from '../hooks/use-storefront';
import { initials, orderRef, tintFor } from '../lib/format';
import { useJustPlacedOnce } from '../lib/just-placed';
import type { StoreOrder } from '../types';
import { StatusPill } from './order-status';
import { PlacedBanner } from './placed-banner';
import { SignInGate } from './sign-in-gate';
import { buttonClass, cardClass, EmptyState, Money } from './ui';

const TABS = ['active', 'completed', 'cancelled'] as const;
type Tab = (typeof TABS)[number];

const tabOf = (order: StoreOrder): Tab =>
  order.status === 'DELIVERED'
    ? 'completed'
    : order.status === 'CANCELLED'
      ? 'cancelled'
      : 'active';

/** The shopper's orders: what is on its way first, then the history. */
export function OrdersPage() {
  const t = useTranslations('storefront');
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const orders = useOrders(signedIn);
  const news = useOrderNews();
  const [picked, setPicked] = useState<Tab | null>(null);
  // Straight from checkout with orders from several shops: say once that they went through.
  const justPlaced = useJustPlacedOnce();

  if (shopper.isLoading) return <OrdersSkeleton />;
  if (!signedIn)
    return <SignInGate title={t('orders.signInTitle')} text={t('orders.signInText')} />;

  const all = orders.data ?? [];
  const counts: Record<Tab, number> = { active: 0, completed: 0, cancelled: 0 };
  const hasNews: Record<Tab, boolean> = { active: false, completed: false, cancelled: false };
  for (const order of all) {
    counts[tabOf(order)] += 1;
    if (news.has(order.id)) hasNews[tabOf(order)] = true;
  }
  // Nothing active, but a merchant cancelled or delivered something: open where the news is.
  const tab =
    picked ?? (counts.active === 0 ? (TABS.find((id) => hasNews[id]) ?? 'active') : 'active');
  const shown = all.filter((o) => tabOf(o) === tab);
  const tabs: Array<{ id: Tab; label: string }> = [
    { id: 'active', label: t('orders.tabActive') },
    { id: 'completed', label: t('orders.tabCompleted') },
    { id: 'cancelled', label: t('orders.tabCancelled') },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 pt-6 sm:px-6 sm:pt-10">
      <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('orders.title')}
      </h1>

      {justPlaced.length > 0 ? (
        <PlacedBanner
          count={justPlaced.length}
          phone={shopper.data?.phone ?? ''}
          className="mt-5"
        />
      ) : null}

      {orders.isError && !orders.data ? (
        <EmptyState
          icon={<RefreshCw className="h-8 w-8" />}
          title={t('orders.loadFailed')}
          action={
            <button
              type="button"
              className={buttonClass.dark}
              onClick={() => void orders.refetch()}
            >
              {t('errors.retry')}
            </button>
          }
        />
      ) : orders.isLoading ? (
        <OrdersSkeleton inline />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<Package className="h-9 w-9" />}
          title={t('orders.emptyTitle')}
          text={t('orders.emptyText')}
          action={
            <Link href="/store" className={buttonClass.primary}>
              {t('cart.startShopping')}
            </Link>
          }
        />
      ) : (
        <>
          <div role="tablist" className="mt-6 inline-flex rounded-full bg-stone-100 p-1">
            {tabs.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setPicked(id)}
                className={cn(
                  'relative flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-semibold transition',
                  tab === id
                    ? 'bg-white text-stone-900 shadow-sm'
                    : 'text-stone-500 hover:text-stone-800',
                )}
              >
                {label}
                {/* How many orders, not news: it stays as long as they do. */}
                {counts[id] > 0 ? (
                  <span
                    className={cn(
                      'rounded-full px-1.5 text-[11px] tabular-nums text-stone-600',
                      tab === id ? 'bg-stone-100' : 'bg-stone-200',
                    )}
                  >
                    {counts[id]}
                  </span>
                ) : null}
                {hasNews[id] ? (
                  <>
                    <span
                      aria-hidden
                      className={cn(
                        'absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-shop ring-2',
                        tab === id ? 'ring-white' : 'ring-stone-100',
                      )}
                    />
                    <span className="sr-only">{t('orders.tabNews')}</span>
                  </>
                ) : null}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="mt-5 space-y-3">
            {shown.length === 0 ? (
              <p className="rounded-3xl border border-dashed border-stone-300 px-6 py-12 text-center text-sm text-stone-500">
                {t('orders.emptyTab')}
              </p>
            ) : (
              shown.map((order) => (
                <OrderCard key={order.id} order={order} isNew={news.has(order.id)} />
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

function OrderCard({ order, isNew }: Readonly<{ order: StoreOrder; isNew: boolean }>) {
  const t = useTranslations('storefront');
  const locale = useLocale();
  const format = useFormatter();
  const shop = order.merchant?.name ?? '';
  const [first, ...rest] = order.orderItems;
  const payNow = order.payment.canPay && order.payment.state === 'UNPAID';
  return (
    <Link
      href={`/store/orders/${encodeURIComponent(order.id)}`}
      className={cn(
        cardClass,
        'group flex items-center gap-4 p-4 transition hover:-translate-y-0.5 hover:shadow-md sm:p-5',
        isNew && 'ring-2 ring-shop/70',
      )}
    >
      <span
        className={cn(
          'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold',
          tintFor(shop || order.id),
        )}
        aria-hidden
      >
        {initials(shop || '#')}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-stone-900">{shop}</span>
          <span className="text-xs font-medium text-stone-400">{orderRef(order.id)}</span>
          {isNew ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-shop-soft px-2 py-0.5 text-[11px] font-bold text-shop-deeper">
              <span className="h-1.5 w-1.5 rounded-full bg-shop-deep" aria-hidden />
              {t('orders.newUpdate')}
            </span>
          ) : null}
        </div>
        <p className="truncate text-sm text-stone-700">
          {first ? `${first.quantity} × ${itemName(first.item, locale)}` : ''}
          {rest.length ? (
            <span className="text-stone-500"> {t('orders.moreItems', { count: rest.length })}</span>
          ) : null}
        </p>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5">
          <StatusPill status={order.status} />
          {order.payment.state === 'PAID' ? (
            <span className="text-xs font-semibold text-emerald-700">✓ {t('orders.paid')}</span>
          ) : null}
          {payNow ? (
            <span className="rounded-full bg-shop px-2.5 py-1 text-xs font-bold text-stone-900">
              {t('orders.payNow')}
            </span>
          ) : null}
          <span className="text-xs text-stone-500">
            {t('orders.placedOn', {
              date: format.dateTime(new Date(order.createdAt), { dateStyle: 'medium' }),
            })}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Money amount={order.totalAmount} className="text-sm font-bold text-stone-900" />
        <ChevronRight className="h-4 w-4 text-stone-400 transition group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

function OrdersSkeleton({ inline }: Readonly<{ inline?: boolean }>) {
  return (
    <div
      className={cn(
        'animate-pulse space-y-3',
        inline ? 'mt-6' : 'mx-auto max-w-3xl px-4 pt-10 sm:px-6',
      )}
      aria-hidden
    >
      {!inline ? <div className="mb-6 h-8 w-48 rounded-lg bg-stone-200/70" /> : null}
      {Array.from({ length: 3 }, (_, i) => (
        <div key={i} className="h-24 rounded-3xl bg-stone-200/70" />
      ))}
    </div>
  );
}
