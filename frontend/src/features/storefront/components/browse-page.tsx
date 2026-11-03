'use client';

import { ChevronDown, RefreshCw, SearchX, ShieldCheck, Store, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useMemo } from 'react';
import { cn } from '@/shared/lib/cn';
import { useCatalog } from '../hooks/use-storefront';
import { discountPercent } from '../lib/format';
import type { CatalogItem } from '../types';
import { ProductGrid } from './product-card';
import { buttonClass, EmptyState, ShopLogo } from './ui';

const SORTS = ['newest', 'price-asc', 'price-desc', 'discount'] as const;
type Sort = (typeof SORTS)[number];

const priceOf = (i: CatalogItem) =>
  discountPercent(i.price, i.discountedPrice) ? i.discountedPrice! : i.price;
const percentOf = (i: CatalogItem) => discountPercent(i.price, i.discountedPrice) ?? 0;

/** A category or shop filter chip (padding is the caller's). */
const chipClass = (active: boolean) =>
  cn(
    'shrink-0 rounded-full text-sm font-medium ring-1 transition',
    active
      ? 'bg-stone-900 text-white ring-stone-900'
      : 'bg-white text-stone-700 ring-stone-200 hover:ring-stone-400',
  );

/**
 * Search results, a category or a shop's shelf. Every filter lives in the URL
 * (?q=&category=&shop=&sort=&stock=1), so results can be shared and the back
 * button works as expected.
 */
export function BrowsePage() {
  const t = useTranslations('storefront');
  const params = useSearchParams();
  const router = useRouter();
  const query = params.get('q')?.trim() ?? '';
  const categoryId = params.get('category') ?? '';
  const shopId = params.get('shop') ?? '';
  const requestedSort = params.get('sort') as Sort | null;
  const sort: Sort = requestedSort && SORTS.includes(requestedSort) ? requestedSort : 'newest';
  const inStockOnly = params.get('stock') === '1';

  const { data, isLoading, isFetching, isError, refetch } = useCatalog({
    search: query,
    categoryId,
    merchantId: shopId,
  });

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [key, value] of Object.entries(patch)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    const qs = next.toString();
    router.replace(qs ? `/store/search?${qs}` : '/store/search', { scroll: false });
  };

  const items = useMemo(() => {
    const list = (data?.items ?? []).filter((i) => !inStockOnly || i.inStock);
    const sorted = [...list];
    if (sort === 'price-asc') sorted.sort((a, b) => priceOf(a) - priceOf(b));
    if (sort === 'price-desc') sorted.sort((a, b) => priceOf(b) - priceOf(a));
    if (sort === 'discount') sorted.sort((a, b) => percentOf(b) - percentOf(a));
    // Sold-out items go last (a stable sort keeps the chosen order otherwise).
    return sorted.sort((a, b) => Number(b.inStock) - Number(a.inStock));
  }, [data, inStockOnly, sort]);

  const shop = shopId ? data?.merchants.find((m) => m.id === shopId) : undefined;
  const category = categoryId ? data?.categories.find((c) => c.id === categoryId) : undefined;
  const title = query
    ? t('browse.resultsFor', { query })
    : (category?.name ?? t('browse.allProducts'));
  const filtered = !!(query || categoryId || shopId || inStockOnly);

  return (
    <div className="mx-auto max-w-7xl px-4 pt-6 sm:px-6 sm:pt-8">
      {shop ? (
        <ShopBanner name={shop.name} logo={shop.logo} count={data?.items.length ?? 0} />
      ) : (
        <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
          {title}
        </h1>
      )}

      {data && data.categories.length > 0 ? (
        <div
          className="no-scrollbar -mx-4 mt-5 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6"
          role="group"
          aria-label={t('search.categories')}
        >
          {[{ id: '', name: t('browse.all') }, ...data.categories].map((c) => (
            <button
              key={c.id || 'all'}
              type="button"
              aria-pressed={categoryId === c.id}
              onClick={() => update({ category: c.id || null })}
              className={cn(chipClass(categoryId === c.id), 'px-4 py-2')}
            >
              {c.name}
            </button>
          ))}
        </div>
      ) : null}

      {data && data.merchants.length > 0 ? (
        <div
          className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6"
          role="group"
          aria-label={t('search.shops')}
        >
          <button
            type="button"
            aria-pressed={!shopId}
            onClick={() => update({ shop: null })}
            className={cn(chipClass(!shopId), 'inline-flex items-center gap-2 py-1 pl-1 pr-4')}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-stone-100 text-stone-600">
              <Store className="h-4 w-4" />
            </span>
            {t('browse.allShops')}
          </button>
          {data.merchants.map((m) => (
            <button
              key={m.id}
              type="button"
              aria-pressed={shopId === m.id}
              onClick={() => update({ shop: m.id })}
              className={cn(
                chipClass(shopId === m.id),
                'inline-flex items-center gap-2 py-1 pl-1 pr-4',
              )}
            >
              <ShopLogo name={m.name} logo={m.logo} className="h-7 w-7 rounded-full text-[10px]" />
              {m.name}
            </button>
          ))}
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-b border-stone-200 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-sm text-stone-600" aria-live="polite">
            {data ? t('browse.resultCount', { count: items.length }) : ' '}
          </p>
          {query ? <FilterPill label={`“${query}”`} onClear={() => update({ q: null })} /> : null}
          {shop && (query || categoryId) ? (
            <FilterPill label={shop.name} onClear={() => update({ shop: null })} />
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            role="switch"
            aria-checked={inStockOnly}
            onClick={() => update({ stock: inStockOnly ? null : '1' })}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white px-3 text-sm font-medium text-stone-700 ring-1 ring-stone-200"
          >
            <span
              className={cn(
                'relative h-5 w-9 rounded-full transition-colors',
                inStockOnly ? 'bg-emerald-500' : 'bg-stone-300',
              )}
            >
              <span
                className={cn(
                  'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform',
                  inStockOnly ? 'translate-x-4.5' : 'translate-x-0.5',
                )}
              />
            </span>
            {t('browse.inStockOnly')}
          </button>
          <label className="relative">
            <span className="sr-only">{t('browse.sort')}</span>
            <select
              value={sort}
              onChange={(e) =>
                update({ sort: e.target.value === 'newest' ? null : e.target.value })
              }
              className="h-10 appearance-none rounded-full bg-white pl-4 pr-9 text-sm font-medium text-stone-700 outline-none ring-1 ring-stone-200 focus:ring-2 focus:ring-shop-deep"
            >
              <option value="newest">{t('browse.sortNewest')}</option>
              <option value="price-asc">{t('browse.sortPriceAsc')}</option>
              <option value="price-desc">{t('browse.sortPriceDesc')}</option>
              <option value="discount">{t('browse.sortDiscount')}</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-500" />
          </label>
        </div>
      </div>

      <div className="pt-6">
        {isError && !data ? (
          <EmptyState
            icon={<RefreshCw className="h-8 w-8" />}
            title={t('errors.loadFailed')}
            action={
              <button type="button" className={buttonClass.dark} onClick={() => void refetch()}>
                {t('errors.retry')}
              </button>
            }
          />
        ) : data && items.length === 0 ? (
          <EmptyState
            icon={<SearchX className="h-9 w-9" />}
            title={t('browse.noResultsTitle')}
            text={t('browse.noResultsText')}
            action={
              filtered ? (
                <button
                  type="button"
                  className={buttonClass.dark}
                  onClick={() => router.replace('/store/search')}
                >
                  {t('browse.clearFilters')}
                </button>
              ) : null
            }
          />
        ) : (
          <ProductGrid items={items} loading={isLoading || isFetching} />
        )}
      </div>
    </div>
  );
}

function FilterPill({ label, onClear }: Readonly<{ label: string; onClear: () => void }>) {
  const t = useTranslations('storefront.search');
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-shop-soft py-1 pl-3 pr-1 text-xs font-semibold text-stone-800">
      <span className="max-w-[12rem] truncate">{label}</span>
      <button
        type="button"
        onClick={onClear}
        aria-label={t('clear')}
        className="rounded-full p-1 text-stone-500 hover:bg-white hover:text-stone-900"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </span>
  );
}

function ShopBanner({
  name,
  logo,
  count,
}: Readonly<{ name: string; logo: string | null; count: number }>) {
  const t = useTranslations('storefront');
  return (
    <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-stone-900 via-stone-800 to-secondary p-6 text-white sm:p-8">
      <div
        className="store-honeycomb pointer-events-none absolute inset-0 opacity-10"
        aria-hidden
      />
      <div className="relative flex items-center gap-4">
        <ShopLogo
          name={name}
          logo={logo}
          className="h-16 w-16 rounded-2xl text-xl font-extrabold shadow-lg sm:h-20 sm:w-20 sm:text-2xl"
        />
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-extrabold tracking-tight sm:text-3xl">{name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-white/80">
            <span className="inline-flex items-center gap-1 font-medium text-shop">
              <ShieldCheck className="h-4 w-4" />
              {t('browse.verifiedMerchant')}
            </span>
            <span>{t('home.itemsCount', { count })}</span>
          </p>
        </div>
      </div>
    </div>
  );
}
