'use client';

import { Gift, House, LayoutGrid, Package, ShoppingBag } from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { Suspense, useEffect, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { useOrderNews, useStoreEarn } from '../hooks/use-storefront';
import { usePageHasActionBar } from '../lib/action-bar';
import { useBrowseMemory } from '../lib/browse-memory';
import { cartCount, rehydrateStores, useCart } from '../lib/cart-store';
import { useSeenOrders } from '../lib/seen-orders';
import { AccountMenu, LanguageSwitch } from './account-menu';
import { CartDrawer } from './cart-drawer';
import { SearchBox } from './search-box';

/** Pages with their own bottom action bar (the tab bar would cover it). */
const hasActionBar = (path: string) =>
  path.startsWith('/store/items/') || path.startsWith('/store/checkout');

/**
 * The web shop's frame: header with search, language, account and cart; a tab
 * bar on phones; the footer. The cart and browsing memory load from this
 * browser's storage after the first render.
 */
export function StoreShell({
  children,
  telegramUrl,
  privacyUrl,
}: Readonly<{ children: ReactNode; telegramUrl: string | null; privacyUrl: string | null }>) {
  const t = useTranslations('storefront.nav');
  const pathname = usePathname();
  const pathBar = hasActionBar(pathname);
  // Some pages show a bar only for part of their life (an order while it can be paid).
  const pageBar = usePageHasActionBar();
  const tabBar = !pathBar && !pageBar;

  useEffect(() => rehydrateStores([useCart, useBrowseMemory, useSeenOrders]), []);

  return (
    <div className="store-app flex min-h-dvh flex-col">
      <a
        href="#store-main"
        className="sr-only z-[60] rounded-full bg-stone-900 px-4 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-3"
      >
        {t('skipToContent')}
      </a>
      {/* By path only: the search row doesn't come and go once the page's data loads. */}
      <StoreHeader compactOnPhone={pathBar} />
      <main id="store-main" className="flex-1">
        {children}
      </main>
      <StoreFooter telegramUrl={telegramUrl} privacyUrl={privacyUrl} />
      {tabBar ? (
        <>
          <div className="h-[calc(4.25rem+env(safe-area-inset-bottom))] md:hidden" aria-hidden />
          <TabBar />
        </>
      ) : (
        // Keeps the end of the footer clear of the page's own bottom bar.
        <div
          className="h-[calc(7.5rem+env(safe-area-inset-bottom))] bg-white lg:hidden"
          aria-hidden
        />
      )}
      <CartDrawer />
    </div>
  );
}

function SearchFallback() {
  return (
    <div className="h-11 w-full rounded-full border border-stone-200 bg-stone-100/80" aria-hidden />
  );
}

function StoreHeader({ compactOnPhone }: Readonly<{ compactOnPhone: boolean }>) {
  const t = useTranslations('storefront');
  return (
    <header className="sticky top-0 z-40 border-b border-stone-200/70 bg-white/90 backdrop-blur-lg">
      {/* Phones: tighter spacing so the row fits 320px screens. */}
      <div className="mx-auto flex h-16 max-w-7xl items-center gap-2 px-4 sm:gap-3 sm:px-6">
        <Link
          href="/store"
          className="flex shrink-0 items-center gap-2 rounded-full sm:gap-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep"
        >
          <Image
            src="/brand/nib-logo.png"
            alt=""
            width={36}
            height={36}
            priority
            className="h-9 w-9"
          />
          <span className="leading-none">
            <span className="block text-lg font-extrabold tracking-tight text-stone-900">
              {t('brand.name')}
            </span>
            <span className="hidden text-[11px] text-stone-500 sm:block">{t('brand.by')}</span>
          </span>
        </Link>
        <div className="mx-4 hidden max-w-2xl flex-1 md:block">
          <Suspense fallback={<SearchFallback />}>
            <SearchBox />
          </Suspense>
        </div>
        <nav className="ml-auto flex items-center gap-0.5" aria-label={t('nav.account')}>
          <LanguageSwitch />
          <EarnLink />
          <OrdersLink />
          <AccountMenu />
          <CartButton />
        </nav>
      </div>
      {compactOnPhone ? null : (
        <div className="px-4 pb-3 md:hidden">
          <Suspense fallback={<SearchFallback />}>
            <SearchBox />
          </Suspense>
        </div>
      )}
    </header>
  );
}

/** A count of orders with news the shopper hasn't opened (see lib/seen-orders). */
function NewsBadge({ count, className }: Readonly<{ count: number; className?: string }>) {
  return (
    <span
      aria-hidden
      className={cn(
        'absolute flex h-4 min-w-4 items-center justify-center rounded-full bg-shop px-1 text-[10px] font-bold tabular-nums text-stone-900 ring-2 ring-white',
        className,
      )}
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}

/** A dot on the Earn link: the shopper has points to use at checkout. */
function SpendableDot({ className }: Readonly<{ className?: string }>) {
  const t = useTranslations('storefront.nav');
  return (
    <span
      className={cn('absolute h-2.5 w-2.5 rounded-full bg-red-600 ring-2 ring-white', className)}
    >
      <span className="sr-only">{t('pointsToSpend')}</span>
    </span>
  );
}

/** Points & referrals, on larger screens (phones have it in the tab bar). */
function EarnLink() {
  const t = useTranslations('storefront.nav');
  const pathname = usePathname();
  const earn = useStoreEarn();
  if (!earn.visible) return null;
  return (
    <Link
      href="/store/earn"
      aria-current={pathname.startsWith('/store/earn') ? 'page' : undefined}
      title={t('earn')}
      className="hidden h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-stone-700 transition hover:bg-stone-100 md:inline-flex"
    >
      <span className="relative">
        <Gift className="h-5 w-5" />
        {earn.spendable ? <SpendableDot className="-right-1 -top-1" /> : null}
      </span>
      {t('earnShort')}
    </Link>
  );
}

function OrdersLink() {
  const t = useTranslations('storefront.nav');
  const news = useOrderNews().size;
  return (
    <Link
      href="/store/orders"
      aria-label={news ? t('ordersNews', { count: news }) : undefined}
      className="hidden h-10 items-center gap-2 rounded-full px-3 text-sm font-medium text-stone-700 transition hover:bg-stone-100 md:inline-flex"
    >
      <span className="relative">
        <Package className="h-5 w-5" />
        {news ? <NewsBadge count={news} className="-right-1 -top-1.5" /> : null}
      </span>
      {t('orders')}
    </Link>
  );
}

function CartButton() {
  const t = useTranslations('storefront.nav');
  const count = useCart((s) => cartCount(s.lines));
  const addedAt = useCart((s) => s.addedAt);
  const open = useCart((s) => s.setDrawerOpen);
  return (
    <button
      type="button"
      onClick={() => open(true)}
      aria-label={t('openCart', { count })}
      className="relative inline-flex h-10 items-center gap-1.5 rounded-full bg-stone-900 pl-2.5 pr-3 text-sm sm:gap-2 sm:pl-3 sm:pr-3.5 font-semibold text-white transition hover:bg-stone-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep focus-visible:ring-offset-2"
    >
      <ShoppingBag className="h-4.5 w-4.5" />
      <span className="hidden sm:inline">{t('cart')}</span>
      <span
        key={addedAt}
        className={cn(
          'flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums',
          count > 0 ? 'bg-shop text-stone-900' : 'bg-white/15 text-white/80',
          addedAt > 0 && 'store-bump',
        )}
      >
        {count}
      </span>
    </button>
  );
}

function TabBar() {
  const t = useTranslations('storefront.nav');
  const pathname = usePathname();
  const count = useCart((s) => cartCount(s.lines));
  const news = useOrderNews().size;
  const earn = useStoreEarn();
  const tabs: Array<{
    href: string;
    label: string;
    icon: typeof House;
    active: boolean;
    badge?: number;
    news?: number;
    dot?: boolean;
  }> = [
    { href: '/store', label: t('home'), icon: House, active: pathname === '/store' },
    {
      href: '/store/search',
      label: t('browse'),
      icon: LayoutGrid,
      active: pathname.startsWith('/store/search'),
    },
    {
      href: '/store/cart',
      label: t('cart'),
      icon: ShoppingBag,
      active: pathname.startsWith('/store/cart'),
      badge: count,
    },
    {
      href: '/store/orders',
      label: t('orders'),
      icon: Package,
      active: pathname.startsWith('/store/orders'),
      news,
    },
  ];
  // Points & referrals, once the program runs (see useStoreEarn).
  if (earn.visible) {
    tabs.push({
      href: '/store/earn',
      label: t('earnShort'),
      icon: Gift,
      active: pathname.startsWith('/store/earn'),
      dot: earn.spendable,
    });
  }
  return (
    <nav
      aria-label={t('home')}
      className="fixed inset-x-0 bottom-0 z-40 border-t border-stone-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg md:hidden"
    >
      <ul className={cn('grid', tabs.length > 4 ? 'grid-cols-5' : 'grid-cols-4')}>
        {tabs.map(({ href, label, icon: Icon, active, badge, news: tabNews, dot }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? 'page' : undefined}
              aria-label={tabNews ? t('ordersNews', { count: tabNews }) : undefined}
              className={cn(
                'relative flex h-[4.25rem] flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors',
                active ? 'text-stone-900' : 'text-stone-500',
              )}
            >
              <span
                className={cn(
                  'relative flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                  active && 'bg-shop/90',
                )}
              >
                <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
                {badge ? (
                  <span className="absolute -top-0.5 right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-stone-900 px-1 text-[10px] font-bold text-white">
                    {badge}
                  </span>
                ) : null}
                {tabNews ? <NewsBadge count={tabNews} className="-top-0.5 right-2" /> : null}
                {dot ? <SpendableDot className="right-3 top-0.5" /> : null}
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

function StoreFooter({
  telegramUrl,
  privacyUrl,
}: Readonly<{ telegramUrl: string | null; privacyUrl: string | null }>) {
  const t = useTranslations('storefront');
  const earn = useStoreEarn();
  const link = 'text-stone-600 transition hover:text-stone-900 hover:underline';
  return (
    <footer className="mt-16 border-t border-stone-200 bg-white">
      <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div>
          <div className="flex items-center gap-2.5">
            <Image src="/brand/nib-logo.png" alt="" width={32} height={32} className="h-8 w-8" />
            <span className="text-lg font-extrabold tracking-tight text-stone-900">
              {t('brand.name')}
            </span>
          </div>
          <p className="mt-3 max-w-sm text-sm leading-relaxed text-stone-600">
            {t('footer.about')}
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-stone-900">{t('footer.howItWorks')}</h2>
          <ol className="mt-3 space-y-2.5 text-sm text-stone-600">
            {[t('footer.step1'), t('footer.step2'), t('footer.step3')].map((step, i) => (
              <li key={step} className="flex items-start gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-shop-soft text-[11px] font-bold text-shop-deeper">
                  {i + 1}
                </span>
                {step}
              </li>
            ))}
          </ol>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-stone-900">{t('footer.help')}</h2>
          <ul className="mt-3 space-y-2.5 text-sm">
            <li>
              <Link href="/store/orders" className={link}>
                {t('footer.trackOrder')}
              </Link>
            </li>
            {earn.visible ? (
              <li>
                <Link href="/store/earn" className={link}>
                  {t('nav.earn')}
                </Link>
              </li>
            ) : null}
            {telegramUrl ? (
              <li>
                <a href={telegramUrl} className={link} target="_blank" rel="noreferrer">
                  {t('footer.telegram')}
                </a>
              </li>
            ) : null}
            {privacyUrl ? (
              <li>
                <a href={privacyUrl} className={link} target="_blank" rel="noreferrer">
                  {t('footer.privacy')}
                </a>
              </li>
            ) : null}
            <li>
              <Link href="/store/sell" className={link}>
                {t('footer.sell')}
              </Link>
            </li>
            <li>
              <Link href="/login" className={link}>
                {t('footer.merchantPortal')}
              </Link>
            </li>
          </ul>
        </div>
      </div>
      <div className="border-t border-stone-100">
        <p className="mx-auto max-w-7xl px-4 py-5 text-xs text-stone-500 sm:px-6">
          {t('footer.rights', { year: new Date().getFullYear() })}
        </p>
      </div>
    </footer>
  );
}
