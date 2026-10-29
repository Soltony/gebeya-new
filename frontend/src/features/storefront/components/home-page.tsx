'use client';

import {
  ArrowRight,
  LayoutGrid,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Store,
  Truck,
} from 'lucide-react';
import Image from 'next/image';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '@/shared/lib/cn';
import { useCatalog } from '../hooks/use-storefront';
import { useBrowseMemory } from '../lib/browse-memory';
import { discountPercent, initials, tintFor } from '../lib/format';
import type { CatalogItem } from '../types';
import { CategoryTile } from './category-tile';
import {
  itemHref,
  ProductCard,
  ProductGrid,
  ProductSkeleton,
  Rail,
  RailItem,
} from './product-card';
import { buttonClass, EmptyState, Money, SectionTitle, StoreImage } from './ui';

const PAGE_SIZE = 20;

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
    const byShop = new Map<string, { id: string; name: string; items: CatalogItem[] }>();
    for (const item of items) {
      const shop = byShop.get(item.merchant.id) ?? { ...item.merchant, items: [] };
      shop.items.push(item);
      byShop.set(item.merchant.id, shop);
    }
    return [...byShop.values()].sort((a, b) => b.items.length - a.items.length);
  }, [items]);

  const showcase = (deals.length >= 3 ? deals : items.filter((i) => i.inStock)).slice(0, 3);

  return (
    <>
      <Hero showcase={showcase} />
      <div className="mx-auto max-w-7xl space-y-14 px-4 sm:px-6">
        <ValueProps />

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

        {data && data.categories.length > 0 ? (
          <section>
            <SectionTitle
              title={t('home.categories')}
              action={<SeeAll href="/store/search" label={t('home.seeAll')} />}
            />
            <Rail label={t('home.categories')}>
              <div role="listitem" className="shrink-0 snap-start">
                <CategoryTile name={t('browse.all')} href="/store/search" icon={LayoutGrid} />
              </div>
              {data.categories.map((category) => (
                <div role="listitem" key={category.id} className="shrink-0 snap-start">
                  <CategoryTile
                    name={category.name}
                    href={`/store/search?category=${encodeURIComponent(category.id)}`}
                  />
                </div>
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

        {shops.length > 1 ? (
          <section>
            <SectionTitle title={t('home.shops')} />
            <Rail label={t('home.shops')}>
              {shops.map((shop) => (
                <RailItem key={shop.id} wide>
                  <ShopCard shop={shop} />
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

function SeeAll({ href, label }: Readonly<{ href: string; label: string }>) {
  return (
    <Link
      href={href}
      className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-secondary hover:underline"
    >
      {label}
      <ArrowRight className="h-4 w-4" />
    </Link>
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

function Hero({ showcase }: Readonly<{ showcase: CatalogItem[] }>) {
  const t = useTranslations('storefront.home');
  return (
    <section className="relative overflow-hidden bg-gradient-to-br from-shop-soft via-[#fff8e7] to-[#fbfaf7]">
      <div
        className="store-honeycomb pointer-events-none absolute inset-0 opacity-70 [mask-image:linear-gradient(100deg,transparent_25%,black_75%)]"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 rounded-full bg-shop/30 blur-3xl"
        aria-hidden
      />
      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-14 pt-10 sm:px-6 sm:pt-14 lg:grid-cols-[1.15fr_1fr] lg:pb-20 lg:pt-16">
        <div className="store-rise">
          <span className="inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1.5 text-xs font-semibold text-shop-deeper shadow-sm ring-1 ring-shop/40">
            <ShieldCheck className="h-4 w-4" />
            {t('heroEyebrow')}
          </span>
          <h1 className="mt-5 text-4xl font-extrabold leading-[1.05] tracking-tight text-stone-900 sm:text-5xl lg:text-6xl">
            {t('heroTitle')}
            <span className="mt-1 block text-secondary">{t('heroAccent')}</span>
          </h1>
          <p className="mt-5 max-w-xl text-base leading-relaxed text-stone-700 sm:text-lg">
            {t('heroSubtitle')}
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <a href="#products" className={cn(buttonClass.dark, 'h-12 px-7')}>
              {t('startShopping')}
              <ArrowRight className="h-4 w-4" />
            </a>
            <Link href="/store/orders" className={cn(buttonClass.outline, 'h-12 bg-white/70 px-7')}>
              {t('trackOrder')}
            </Link>
          </div>
        </div>
        <Showcase items={showcase} />
      </div>
    </section>
  );
}

const FAN = [
  'left-0 top-10 -rotate-6 lg:left-2',
  'right-0 top-0 rotate-6 lg:right-2',
  'bottom-0 left-1/2 z-10 -translate-x-1/2 -rotate-1',
];

/** Three real products fanned out like cards (the brand mark until the shelves fill). */
function Showcase({ items }: Readonly<{ items: CatalogItem[] }>) {
  const t = useTranslations('storefront.product');
  if (items.length < 3) {
    return (
      <div
        className="relative mx-auto hidden h-80 w-80 items-center justify-center sm:flex"
        aria-hidden
      >
        <div className="absolute inset-6 rounded-full bg-white/70 shadow-2xl" />
        <Image
          src="/brand/nib-logo.png"
          alt=""
          width={180}
          height={180}
          className="relative"
          priority
        />
      </div>
    );
  }
  return (
    <div className="relative mx-auto hidden h-[360px] w-full max-w-md sm:block lg:h-[420px]">
      {items.map((item, i) => {
        const percent = discountPercent(item.price, item.discountedPrice);
        return (
          <Link
            key={item.id}
            href={itemHref(item.id)}
            className={cn(
              'store-rise absolute w-44 rounded-3xl bg-white p-2.5 shadow-xl ring-1 ring-stone-900/5 transition duration-300 hover:z-20 hover:-translate-y-2 hover:rotate-0 hover:shadow-2xl lg:w-52',
              FAN[i],
            )}
            style={{ animationDelay: `${120 + i * 90}ms` }}
          >
            <StoreImage
              src={item.image}
              alt={item.name}
              eager
              className="aspect-square rounded-2xl"
            />
            {percent ? (
              <span className="absolute left-4 top-4 rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white shadow">
                {t('off', { percent })}
              </span>
            ) : null}
            <div className="px-1 pb-1 pt-2">
              <p className="truncate text-sm font-semibold text-stone-900">{item.name}</p>
              <Money
                amount={percent ? item.discountedPrice! : item.price}
                className="text-sm font-bold text-secondary"
              />
            </div>
          </Link>
        );
      })}
    </div>
  );
}

function ValueProps() {
  const t = useTranslations('storefront.home');
  const values = [
    { icon: ShieldCheck, title: t('valueVerified'), text: t('valueVerifiedText') },
    { icon: Truck, title: t('valueDelivery'), text: t('valueDeliveryText') },
    { icon: Smartphone, title: t('valuePhone'), text: t('valuePhoneText') },
  ];
  return (
    <section className="no-scrollbar relative z-10 -mx-4 -mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0 sm:pb-0">
      {values.map(({ icon: Icon, title, text }) => (
        <div
          key={title}
          className="flex w-[80%] shrink-0 snap-start items-start gap-3 rounded-2xl bg-white p-4 shadow-[0_8px_30px_rgba(28,25,23,0.06)] ring-1 ring-stone-200/70 sm:w-auto"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-shop-soft text-shop-deeper">
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="text-sm font-semibold text-stone-900">{title}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-stone-600">{text}</p>
          </div>
        </div>
      ))}
    </section>
  );
}

function ShopCard({
  shop,
}: Readonly<{ shop: { id: string; name: string; items: CatalogItem[] } }>) {
  const t = useTranslations('storefront');
  return (
    <Link
      href={`/store/search?shop=${encodeURIComponent(shop.id)}`}
      className="group block rounded-3xl bg-white p-4 ring-1 ring-stone-200/80 transition hover:-translate-y-0.5 hover:shadow-lg"
    >
      <div className="flex items-center gap-3">
        <span
          className={cn(
            'flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-sm font-bold',
            tintFor(shop.name),
          )}
        >
          {initials(shop.name)}
        </span>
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
