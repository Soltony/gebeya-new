'use client';

import { ArrowRight, ShoppingBag } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { cn } from '@/shared/lib/cn';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';
import { useCartQuotes } from '../hooks/use-cart-quotes';
import { useCart } from '../lib/cart-store';
import { CartGroups } from './cart-contents';
import { buttonClass, EmptyState, Money } from './ui';

/** The cart, slid in from the side of any page. */
export function CartDrawer() {
  const t = useTranslations('storefront.cart');
  const open = useCart((s) => s.drawerOpen);
  const setOpen = useCart((s) => s.setDrawerOpen);
  const pathname = usePathname();
  const cart = useCartQuotes(open);
  const close = () => setOpen(false);

  // Following a link from the drawer closes it.
  useEffect(() => {
    if (useCart.getState().drawerOpen) setOpen(false);
  }, [pathname, setOpen]);

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" className="flex w-full flex-col gap-0 bg-stone-50 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-stone-200 bg-white px-5 py-4 text-left">
          <SheetTitle className="flex items-center gap-2 text-lg font-bold text-stone-900">
            <ShoppingBag className="h-5 w-5 text-shop-deep" />
            {t('title')}
            {cart.count > 0 ? (
              <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-semibold text-stone-600">
                {t('items', { count: cart.count })}
              </span>
            ) : null}
          </SheetTitle>
          <SheetDescription className="sr-only">{t('noChargeYet')}</SheetDescription>
        </SheetHeader>

        {cart.lines.length === 0 ? (
          <div className="flex flex-1 items-center justify-center">
            <EmptyState
              icon={<ShoppingBag className="h-9 w-9" />}
              title={t('emptyTitle')}
              text={t('emptyText')}
              action={
                <Link href="/store" onClick={close} className={buttonClass.primary}>
                  {t('startShopping')}
                </Link>
              }
            />
          </div>
        ) : (
          <>
            <div className="flex-1 overflow-y-auto px-4 py-4">
              <CartGroups groups={cart.groups} onNavigate={close} />
            </div>
            <div className="space-y-3 border-t border-stone-200 bg-white px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4">
              {cart.groups.length > 1 ? (
                <p className="rounded-xl bg-shop-soft/70 px-3 py-2 text-xs text-stone-700">
                  {t('separateOrders', { count: cart.groups.length })}
                </p>
              ) : null}
              <div className="flex items-baseline justify-between">
                <span className="text-sm text-stone-600">{t('total')}</span>
                <Money
                  amount={cart.total}
                  className={cn('text-xl font-bold text-stone-900', !cart.ready && 'opacity-60')}
                />
              </div>
              <Link
                href="/store/checkout"
                onClick={close}
                aria-disabled={cart.hasErrors}
                className={cn(
                  buttonClass.primary,
                  'w-full',
                  cart.hasErrors && 'pointer-events-none opacity-50',
                )}
              >
                {t('checkout')}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <div className="flex items-center justify-between text-sm">
                <Link
                  href="/store/cart"
                  onClick={close}
                  className="font-medium text-secondary hover:underline"
                >
                  {t('viewCart')}
                </Link>
                <span className="text-xs text-stone-500">{t('noChargeYet')}</span>
              </div>
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
