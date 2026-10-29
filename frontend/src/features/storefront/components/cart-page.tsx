'use client';

import { ArrowRight, ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { cn } from '@/shared/lib/cn';
import { useCartQuotes } from '../hooks/use-cart-quotes';
import { useCartHydrated } from '../lib/cart-store';
import { CartGroups } from './cart-contents';
import { buttonClass, cardClass, EmptyState, Money } from './ui';

/** The full cart (phones reach it from the tab bar; wide screens also have the drawer). */
export function CartPage() {
  const t = useTranslations('storefront.cart');
  const hydrated = useCartHydrated();
  const cart = useCartQuotes();

  if (!hydrated) {
    return (
      <div className="mx-auto max-w-6xl animate-pulse space-y-3 px-4 pt-10 sm:px-6" aria-hidden>
        <div className="h-8 w-48 rounded-lg bg-stone-200/70" />
        <div className="h-48 rounded-3xl bg-stone-200/70" />
      </div>
    );
  }

  if (cart.lines.length === 0) {
    return (
      <EmptyState
        icon={<ShoppingBag className="h-9 w-9" />}
        title={t('emptyTitle')}
        text={t('emptyText')}
        action={
          <Link href="/store" className={buttonClass.primary}>
            {t('startShopping')}
          </Link>
        }
      />
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 pt-6 sm:px-6 sm:pt-10">
      <h1 className="flex items-baseline gap-3 text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('title')}
        <span className="text-base font-medium text-stone-500">
          {t('items', { count: cart.count })}
        </span>
      </h1>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1.6fr_1fr]">
        <div className="space-y-3">
          {cart.groups.length > 1 ? (
            <p className="rounded-2xl bg-shop-soft/70 px-4 py-3 text-sm text-stone-700">
              {t('separateOrders', { count: cart.groups.length })}
            </p>
          ) : null}
          <CartGroups groups={cart.groups} />
        </div>
        <aside className={cn(cardClass, 'h-fit space-y-4 p-5 lg:sticky lg:top-24')}>
          {cart.groups.map((group) => (
            <div
              key={group.merchant.id}
              className="flex items-baseline justify-between gap-3 text-sm"
            >
              <span className="truncate text-stone-600">{group.merchant.name}</span>
              <Money
                amount={group.total}
                className={cn('font-medium text-stone-900', group.pending && 'opacity-50')}
              />
            </div>
          ))}
          {cart.discount > 0 ? (
            <div className="flex items-baseline justify-between text-sm text-red-700">
              <span>{t('discount')}</span>
              <span>
                −<Money amount={cart.discount} />
              </span>
            </div>
          ) : null}
          <div className="flex items-baseline justify-between border-t border-stone-100 pt-4">
            <span className="font-semibold text-stone-800">{t('total')}</span>
            <Money
              amount={cart.total}
              className={cn('text-2xl font-extrabold text-stone-900', !cart.ready && 'opacity-60')}
            />
          </div>
          {cart.hasErrors ? (
            <p className="text-sm font-medium text-red-600">{t('fixToContinue')}</p>
          ) : null}
          <Link
            href="/store/checkout"
            aria-disabled={cart.hasErrors}
            className={cn(
              buttonClass.primary,
              'h-12 w-full text-base',
              cart.hasErrors && 'pointer-events-none opacity-50',
            )}
          >
            {t('checkout')}
            <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="text-center text-xs text-stone-500">{t('noChargeYet')}</p>
          <Link href="/store" className={cn(buttonClass.ghost, 'w-full')}>
            {t('continueShopping')}
          </Link>
        </aside>
      </div>
    </div>
  );
}
