'use client';

import { useTranslations } from 'next-intl';
import Image from 'next/image';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, HandCoins, Package, Store } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { bffFetch } from '@/infrastructure/api/bff-fetch';

/**
 * The mini app's frame: a white header (the Gebeya mark, or a back arrow and a
 * title) and, on the top-level screens, a tab bar for Shop, Orders and Loans.
 */

export type MiniTab = 'shop' | 'orders' | 'loans';

/** The borrower (their phone number) the super app opened the mini app for. */
export function useBorrowerId(): string {
  const params = useSearchParams();
  return params?.get('borrowerId') || params?.get('borrowerid') || '';
}

/** A mini-app link that keeps the borrower id, as every screen reads it from the URL. */
export function miniHref(
  path: string,
  borrowerId: string,
  extra: Record<string, string | null | undefined> = {},
): string {
  const params = new URLSearchParams();
  if (borrowerId) params.set('borrowerId', borrowerId);
  for (const [key, value] of Object.entries(extra)) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export const tabHref: Record<MiniTab, (borrowerId: string) => string> = {
  shop: (b) => miniHref('/loan', b, { view: 'shop' }),
  orders: (b) => miniHref('/bnpl/orders', b),
  loans: (b) => miniHref('/history', b),
};

// Statuses that mean the merchant answered (accepted, sent out, or cancelled).
export const MERCHANT_RESPONDED_STATUSES = ['PENDING_DELIVERY', 'ON_DELIVERY', 'CANCELLED'];
export const seenOrderResponsesKey = (borrowerId: string) =>
  `bnpl_seen_order_responses:${borrowerId}`;
/** Sent by the orders screen when it marks replies as seen. */
export const ORDERS_SEEN_EVENT = 'mini:orders-seen';

export function readSeenResponses(borrowerId: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(seenOrderResponsesKey(borrowerId));
    return new Set<string>(raw ? JSON.parse(raw) : []);
  } catch {
    return new Set();
  }
}

export function unseenResponses(
  orders: Array<{ id: string; status: string }>,
  seen: Set<string>,
): number {
  return orders.filter(
    (o) => MERCHANT_RESPONDED_STATUSES.includes(o.status) && !seen.has(`${o.id}:${o.status}`),
  ).length;
}

/** How many merchant replies the borrower has not looked at yet (the Orders badge). */
function useOrderUpdates(borrowerId: string, enabled: boolean): number {
  const [orders, setOrders] = useState<Array<{ id: string; status: string }>>([]);
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!enabled || !borrowerId) return;
    let cancelled = false;
    bffFetch(`/api/bnpl/orders?borrowerId=${encodeURIComponent(borrowerId)}`)
      .then((r) => r.json())
      .then((list) => {
        if (!cancelled && Array.isArray(list)) setOrders(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [borrowerId, enabled]);

  const recount = useCallback(
    () => setCount(unseenResponses(orders, readSeenResponses(borrowerId))),
    [orders, borrowerId],
  );

  useEffect(() => {
    recount();
    window.addEventListener(ORDERS_SEEN_EVENT, recount);
    return () => window.removeEventListener(ORDERS_SEEN_EVENT, recount);
  }, [recount]);

  return count;
}

function BackButton({ back }: { back: (() => void) | string }) {
  const t = useTranslations('borrowerPortal.miniShell');
  const router = useRouter();
  return (
    <button
      type="button"
      aria-label={t('back')}
      onClick={() => {
        if (typeof back === 'function') back();
        else if (window.history.length > 1) router.back();
        else router.push(back);
      }}
      className="mini-pressable -ml-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-stone-800 hover:bg-stone-100"
    >
      <ArrowLeft className="h-5 w-5" />
    </button>
  );
}

export function MiniHeader({
  title,
  subtitle,
  back,
  right,
  brand,
  children,
}: Readonly<{
  title?: ReactNode;
  subtitle?: ReactNode;
  /** A handler, or the page to open when there is no history to go back to. */
  back?: (() => void) | string;
  right?: ReactNode;
  /** Shows the Gebeya mark instead of a title (top-level screens). */
  brand?: boolean;
  /** A second row, e.g. a search field. */
  children?: ReactNode;
}>) {
  const t = useTranslations('borrowerPortal.miniShell');
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-white/90 pt-[env(safe-area-inset-top)] backdrop-blur-lg">
      <div className="mx-auto flex h-14 max-w-2xl items-center gap-2 px-3">
        {back ? <BackButton back={back} /> : null}
        {brand ? (
          <div className="flex min-w-0 items-center gap-2.5 pl-1">
            <Image
              src="/brand/nib-logo.png"
              alt=""
              width={32}
              height={32}
              priority
              className="h-8 w-8"
            />
            <span className="leading-none">
              <span className="block text-[17px] font-extrabold tracking-tight text-stone-900">
                {t('gebeya')}
              </span>
              <span className="mt-0.5 block text-[11px] text-stone-500">
                {t('byNibInternationalBank')}
              </span>
            </span>
          </div>
        ) : (
          <div className={cn('min-w-0 flex-1', !back && 'pl-1')}>
            {title ? (
              <h1 className="truncate text-[17px] font-bold leading-tight text-stone-900">
                {title}
              </h1>
            ) : null}
            {subtitle ? <p className="truncate text-xs text-stone-500">{subtitle}</p> : null}
          </div>
        )}
        {right ? <div className="ml-auto flex shrink-0 items-center gap-1">{right}</div> : null}
      </div>
      {children ? <div className="mx-auto max-w-2xl px-4 pb-3">{children}</div> : null}
    </header>
  );
}

export function MiniTabBar({
  active,
  borrowerId,
  ordersBadge,
}: Readonly<{
  active: MiniTab;
  borrowerId: string;
  /** The orders screen counts its own; elsewhere the bar asks for it. */
  ordersBadge?: number;
}>) {
  const t = useTranslations('borrowerPortal.miniShell');
  const fetched = useOrderUpdates(borrowerId, ordersBadge === undefined);
  const badge = ordersBadge ?? fetched;
  const tabs = [
    { key: 'shop' as const, label: t('shop'), icon: Store },
    { key: 'orders' as const, label: t('orders'), icon: Package, badge },
    { key: 'loans' as const, label: t('loans'), icon: HandCoins },
  ];
  return (
    <>
      <div className="h-[calc(4.25rem+env(safe-area-inset-bottom))]" aria-hidden />
      <nav
        aria-label={t('main')}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg"
      >
        <ul className="mx-auto grid max-w-2xl grid-cols-3">
          {tabs.map(({ key, label, icon: Icon, badge: count }) => {
            const isActive = key === active;
            return (
              <li key={key}>
                <Link
                  href={tabHref[key](borrowerId)}
                  aria-current={isActive ? 'page' : undefined}
                  className={cn(
                    'flex h-[4.25rem] flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors',
                    isActive ? 'text-stone-900' : 'text-stone-500',
                  )}
                >
                  <span
                    className={cn(
                      'relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                      isActive && 'bg-shop',
                    )}
                  >
                    <Icon className="h-5 w-5" strokeWidth={isActive ? 2.25 : 1.75} />
                    {count ? (
                      <span className="absolute -top-0.5 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
                        {count}
                        <span className="sr-only"> {t('newUpdates')}</span>
                      </span>
                    ) : null}
                  </span>
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}

/** A bar fixed to the bottom for the screen's main action (with room kept for it). */
export function ActionBar({
  children,
  spacer = 'h-28',
}: Readonly<{ children: ReactNode; spacer?: string }>) {
  return (
    <>
      <div className={spacer} aria-hidden />
      <div className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg">
        <div className="mx-auto max-w-2xl px-4 py-3">{children}</div>
      </div>
    </>
  );
}
