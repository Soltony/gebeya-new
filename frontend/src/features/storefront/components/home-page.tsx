'use client';

import {
  ArrowRight,
  LayoutGrid,
  PackageCheck,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { useCatalog } from '../hooks/use-storefront';
import { useBrowseMemory } from '../lib/browse-memory';
import { discountPercent } from '../lib/format';
import type { CatalogItem } from '../types';
import { CategoryChip, CategoryChipsSkeleton } from './category-chip';
import {
  itemHref,
  ProductCard,
  ProductGrid,
  ProductSkeleton,
  Rail,
  RailItem,
} from './product-card';
import { buttonClass, EmptyState, Money, SectionTitle, ShopLogo, StoreImage } from './ui';

const PAGE_SIZE = 20;

type Shop = { id: string; name: string; logo: string | null; items: CatalogItem[] };

const percentOff = (item: CatalogItem) => discountPercent(item.price, item.discountedPrice) ?? 0;

/** The shop's front page: what's on offer at a glance, then everything. */
export function HomePage() {
  const t = useTranslations('storefront');
  const { data, isLoading, isError, refetch, isFetching } = useCatalog({});
  const recent = useBrowseMemory((s) => s.recent);
  const items = useMemo(() => data?.items ?? [], [data]);

  const deals = useMemo(
    () =>
      items
        .filter((i) => i.inStock && percentOff(i) > 0)
        .sort((a, b) => percentOff(b) - percentOff(a))
        .slice(0, 12),
    [items],
  );

  const shops = useMemo(() => {
    const logos = new Map(data?.merchants.map((m) => [m.id, m.logo]));
    const byShop = new Map<string, Shop>();
    for (const item of items) {
      const shop = byShop.get(item.merchant.id) ?? {
        ...item.merchant,
        logo: logos.get(item.merchant.id) ?? null,
        items: [],
      };
      shop.items.push(item);
      byShop.set(item.merchant.id, shop);
    }
    return [...byShop.values()].sort((a, b) => b.items.length - a.items.length);
  }, [data, items]);

  const showcase = (deals.length >= 3 ? deals : items.filter((i) => i.inStock)).slice(0, 3);

  return (
    <>
      <Hero showcase={showcase} loading={isLoading} />
      <div className="mx-auto max-w-7xl space-y-14 px-4 pt-10 sm:px-6">
        {isError && !data ? (
          <EmptyState
            icon={<RefreshCw className="h-8 w-8" />}
            title={t('errors.loadFailed')}
            action={
              <button
                type="button"
                className={buttonClass.dark}
                onClick={() => void refetch()}
                disabled={isFetching}
              >
                {t('errors.retry')}
              </button>
            }
          />
        ) : null}

        {isLoading ? <CategoryChipsSkeleton /> : null}
        {data && data.categories.length > 0 ? (
          // One slim row: swipes sideways on phones, wraps on wider screens.
          <nav
            aria-label={t('home.categories')}
            className="no-scrollbar -mx-4 flex gap-2.5 overflow-x-auto px-4 py-1 sm:-mx-6 sm:px-6 md:mx-0 md:flex-wrap md:overflow-visible md:px-0"
          >
            <CategoryChip
              name={t('browse.allProducts')}
              href="/store/search"
              icon={LayoutGrid}
              tint="bg-stone-900 text-white"
            />
            {data.categories.map((category) => (
              <CategoryChip
                key={category.id}
                name={category.name}
                href={`/store/search?category=${encodeURIComponent(category.id)}`}
              />
            ))}
          </nav>
        ) : null}

        {shops.length > 0 ? (
          <section>
            <SectionTitle title={t('home.merchants')} />
            <Rail label={t('home.merchants')}>
              {shops.map((shop) => (
                <RailItem key={shop.id} wide>
                  <ShopCard shop={shop} />
                </RailItem>
              ))}
            </Rail>
          </section>
        ) : null}

        {isLoading ? (
          <section>
            <div className="mb-4 h-7 w-48 animate-pulse rounded-lg bg-stone-200/70" />
            <div className="flex gap-4 overflow-hidden">
              {Array.from({ length: 6 }, (_, i) => (
                <ProductSkeleton key={i} className="w-40 shrink-0 sm:w-48" />
              ))}
            </div>
          </section>
        ) : null}

        {deals.length > 0 ? (
          <section className="relative -mx-4 overflow-hidden bg-gradient-to-br from-red-50 via-orange-50 to-shop-soft px-4 py-8 sm:mx-0 sm:rounded-[2rem] sm:px-8">
            <SectionTitle title={t('home.deals')} subtitle={t('home.dealsText')} />
            <Rail label={t('home.deals')}>
              {deals.map((item) => (
                <RailItem key={item.id}>
                  <ProductCard item={item} />
                </RailItem>
              ))}
            </Rail>
          </section>
        ) : null}

        {recent.length > 0 ? (
          <section>
            <SectionTitle title={t('home.recentlyViewed')} />
            <Rail label={t('home.recentlyViewed')}>
              {recent.map((item) => (
                <RailItem key={item.id}>
                  <ProductCard item={item} />
                </RailItem>
              ))}
            </Rail>
          </section>
        ) : null}

        {data ? (
          <section id="products" className="scroll-mt-28">
            <SectionTitle
              title={t('home.allProducts')}
              subtitle={items.length ? t('home.itemsCount', { count: items.length }) : undefined}
            />
            {items.length === 0 ? (
              <EmptyState
                icon={<Store className="h-9 w-9" />}
                title={t('home.emptyTitle')}
                text={t('home.emptyText')}
              />
            ) : (
              <PagedGrid items={items} />
            )}
          </section>
        ) : null}
      </div>
    </>
  );
}

/** Everything, a page at a time: the next page loads as the end comes into view. */
function PagedGrid({ items }: Readonly<{ items: CatalogItem[] }>) {
  const t = useTranslations('storefront.home');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const sentinel = useRef<HTMLDivElement>(null);
  const more = visible < items.length;

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !more) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setVisible((v) => v + PAGE_SIZE);
      },
      { rootMargin: '400px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [more]);

  return (
    <>
      <ProductGrid items={items.slice(0, visible)} />
      {more ? (
        <div ref={sentinel} className="mt-10 flex justify-center">
          <button
            type="button"
            className={buttonClass.outline}
            onClick={() => setVisible((v) => v + PAGE_SIZE)}
          >
            {t('showMore')}
          </button>
        </div>
      ) : null}
    </>
  );
}

/**
 * The shop's banner: one plain promise on the bank's gold, real products beside
 * it, and the reasons to trust the shop underneath. The bank's name lives in the
 * header and in the first reason, not as a badge over the headline.
 */
function Hero({ showcase, loading }: Readonly<{ showcase: CatalogItem[]; loading: boolean }>) {
  const t = useTranslations('storefront.home');
  return (
    <section className="mx-auto max-w-7xl px-4 pt-4 sm:px-6 sm:pt-6">
      <div className="relative overflow-hidden rounded-[1.75rem] bg-shop">
        {/* The NIB honeycomb, pressed into the gold rather than laid over it. */}
        <div
          className="store-honeycomb pointer-events-none absolute inset-0 opacity-50 mix-blend-multiply [mask-image:linear-gradient(100deg,transparent_35%,black_85%)]"
          aria-hidden
        />
        <div className="relative grid items-center gap-10 px-6 py-8 sm:px-10 sm:py-12 lg:grid-cols-[minmax(0,1fr)_22rem] lg:py-10 lg:pl-12 lg:pr-8 xl:grid-cols-[minmax(0,1fr)_30rem]">
          <div className="store-rise">
            <h1 className="text-[1.75rem] font-bold leading-[1.1] tracking-tight text-stone-900 sm:text-4xl lg:text-[2.75rem] xl:text-5xl">
              <span className="block">{t('heroTitle')}</span>
              <span className="block">{t('heroAccent')}</span>
            </h1>
            <p className="mt-3 max-w-md text-[15px] leading-relaxed text-stone-800 sm:mt-5 sm:text-lg">
              {t('heroSubtitle')}
            </p>
            <div className="mt-6 flex flex-wrap gap-3 sm:mt-8">
              <a href="#products" className={cn(buttonClass.dark, 'h-12 px-6')}>
                {t('startShopping')}
                <ArrowRight className="h-4 w-4" />
              </a>
              {/* Phones have Orders in the tab bar. */}
              <Link
                href="/store/orders"
                className={cn(
                  buttonClass.outline,
                  'hidden h-12 border-transparent px-6 hover:bg-stone-50 sm:inline-flex',
                )}
              >
                {t('trackOrder')}
              </Link>
            </div>
          </div>
          <Showcase items={showcase} loading={loading} />
        </div>
      </div>
      <Perks />
    </section>
  );
}

const PERKS = [
  { icon: ShieldCheck, title: 'perkVerified', text: 'perkVerifiedText' },
  { icon: Smartphone, title: 'perkPay', text: 'perkPayText' },
  { icon: PackageCheck, title: 'perkTrack', text: 'perkTrackText' },
] as const;

/** Why this shop can be trusted, in three short lines (just the titles on phones). */
function Perks() {
  const t = useTranslations('storefront.home');
  return (
    <ul
      aria-label={t('perksLabel')}
      className="mt-3 grid grid-cols-3 divide-x divide-stone-200 rounded-2xl bg-white py-3.5 ring-1 ring-stone-200/80 sm:mt-4 sm:py-5"
    >
      {PERKS.map(({ icon: Icon, title, text }) => (
        <li
          key={title}
          className="flex flex-col items-center gap-1.5 px-2 text-center sm:flex-row sm:items-start sm:gap-3 sm:px-6 sm:text-left"
        >
          <Icon className="h-5 w-5 shrink-0 text-shop-deeper sm:mt-0.5" strokeWidth={1.75} />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-stone-900 sm:text-sm">{t(title)}</p>
            <p className="mt-0.5 hidden text-sm text-stone-500 sm:block">{t(text)}</p>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Three real products as a tidy mosaic (the brand mark until the shelves fill). */
function Showcase({ items, loading }: Readonly<{ items: CatalogItem[]; loading: boolean }>) {
  const t = useTranslations('storefront.product');
  const mosaic = 'hidden h-[22rem] grid-cols-2 grid-rows-2 gap-3 lg:grid xl:h-[24rem]';
  if (loading) {
    return (
      <div className={mosaic} aria-hidden>
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className={cn('animate-pulse rounded-2xl bg-white/40', i === 0 && 'row-span-2')}
          />
        ))}
      </div>
    );
  }
  if (items.length < 3) {
    return (
      <div className="hidden justify-center lg:flex" aria-hidden>
        <div className="flex h-60 w-60 items-center justify-center rounded-full bg-white/75 shadow-xl shadow-shop-deep/20">
          <Image src="/brand/nib-logo.png" alt="" width={140} height={140} priority />
        </div>
      </div>
    );
  }
  return (
    <div className={mosaic}>
      {items.map((item, i) => {
        const percent = discountPercent(item.price, item.discountedPrice);
        return (
          <Link
            key={item.id}
            href={itemHref(item.id)}
            className={cn(
              'store-rise group relative overflow-hidden rounded-2xl bg-white shadow-lg shadow-shop-deep/25 ring-1 ring-stone-900/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-stone-900',
              i === 0 && 'row-span-2',
            )}
            style={{ animationDelay: `${100 + i * 80}ms` }}
          >
            <StoreImage
              src={item.image}
              alt={item.name}
              eager
              className="h-full w-full"
              imgClassName="transition duration-500 group-hover:scale-105"
            />
            {percent ? (
              <span className="absolute left-3 top-3 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white">
                {t('off', { percent })}
              </span>
            ) : null}
            {/* A price tag, sized to its text so it covers little of the photo. */}
            <div className="absolute bottom-2 left-2 max-w-[calc(100%-1rem)] rounded-xl bg-white/95 px-2.5 py-1.5 shadow-sm">
              <p className="truncate text-xs font-medium text-stone-600">{item.name}</p>
              <Money
                amount={percent ? item.discountedPrice! : item.price}
                className="block text-sm font-bold text-stone-900"
              />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function ShopCard({ shop }: Readonly<{ shop: Shop }>) {
  const t = useTranslations('storefront');
  return (
    <Link
      href={`/store/search?shop=${encodeURIComponent(shop.id)}`}
      className="group block rounded-3xl bg-white p-4 ring-1 ring-stone-200/80 transition hover:-translate-y-0.5 hover:shadow-lg"
    >
      <div className="flex items-center gap-3">
        <ShopLogo name={shop.name} logo={shop.logo} className="h-12 w-12 rounded-2xl text-sm" />
        <div className="min-w-0">
          <p className="truncate font-semibold text-stone-900">{shop.name}</p>
          <p className="flex items-center gap-1 text-xs text-stone-500">
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
            {t('home.itemsCount', { count: shop.items.length })}
          </p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {shop.items.slice(0, 3).map((item) => (
          <StoreImage key={item.id} src={item.image} alt="" className="aspect-square rounded-xl" />
        ))}
      </div>
      <p className="mt-3 flex items-center gap-1 text-sm font-semibold text-secondary">
        {t('item.visitShop')}
        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
      </p>
    </Link>
  );
}
