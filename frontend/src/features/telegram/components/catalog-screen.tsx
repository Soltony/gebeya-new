'use client';

/* Moved from gebeya/src/components/telegram/catalog-screen.tsx; imports adapted to AppCore. */
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, Search, SearchX, Store, Truck, X } from 'lucide-react';
import { itemName } from '@/shared/i18n/bilingual';
import { cn } from '@/shared/lib/cn';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { useBackButton } from '@/features/telegram/components/use-telegram-buttons';
import { TgTabs } from '@/features/telegram/components/tg-tabs';
import {
  EmptyState,
  ItemImage,
  Price,
  Skeleton,
  ToneIcon,
} from '@/features/telegram/components/ui';
import type { CatalogItem, CatalogResponse } from '@/features/telegram/components/types';

const SEARCH_DEBOUNCE_MS = 300;

export function CatalogScreen() {
  const t = useTranslations('telegram.catalogScreen');
  const { api, me, tap } = useTelegram();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [merchantId, setMerchantId] = useState('');
  const [data, setData] = useState<CatalogResponse | null>(null);
  // Shops with something to order here, from the unfiltered catalogue (the
  // answer's own merchant list also names shops that only sell on credit).
  const [shops, setShops] = useState<CatalogResponse['merchants']>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useBackButton(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (categoryId) params.set('categoryId', categoryId);
    if (merchantId) params.set('merchantId', merchantId);
    api<CatalogResponse>(`/api/tg/catalog?${params.toString()}`)
      .then((result) => {
        if (cancelled) return;
        setData(result);
        if (!debouncedSearch && !categoryId && !merchantId) setShops(shopsOf(result.items));
        setError(null);
      })
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [api, debouncedSearch, categoryId, merchantId, attempt]);

  const filtered = Boolean(debouncedSearch || categoryId || merchantId);
  const clearFilters = useCallback(() => {
    setSearch('');
    setDebouncedSearch('');
    setCategoryId('');
    setMerchantId('');
  }, []);

  const shop = shops.find((m) => m.id === merchantId) ?? null;
  const category = data?.categories.find((c) => c.id === categoryId) ?? null;
  const heading = debouncedSearch
    ? t('resultsFor', { search: debouncedSearch })
    : (category?.name ?? (shop ? shop.name : t('allProducts')));

  return (
    <div>
      <header className="flex items-center gap-3 px-4 pb-1 pt-4">
        {}
        <img src="/brand/nib-logo.png" alt="" width={40} height={40} className="h-10 w-10" />
        <div className="min-w-0">
          <p className="tg-hint truncate text-[13px]">
            {me?.firstName ? t('selam', { firstName: me.firstName }) : t('selam2')}
          </p>
          <h1 className="truncate text-[20px] font-bold leading-tight">{t('whatAreYouLooking')}</h1>
        </div>
      </header>

      <div className="tg-sticky-top sticky top-0 z-20 space-y-2.5 px-4 pb-2.5 pt-2.5">
        <div className="relative">
          <Search className="tg-hint pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('searchProductsOrShops')}
            aria-label={t('searchProductsOrShops')}
            className="tg-input h-11 w-full rounded-xl pl-10 pr-10 text-[16px]"
            inputMode="search"
            enterKeyHint="search"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="tg-hint absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full"
              aria-label={t('clearSearch')}
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {data && data.categories.length > 0 && (
          <div
            className="tg-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4"
            role="group"
            aria-label={t('categories')}
          >
            {[{ id: '', name: t('all') }, ...data.categories].map((c) => (
              <button
                key={c.id || 'all'}
                type="button"
                data-active={categoryId === c.id}
                aria-pressed={categoryId === c.id}
                onClick={() => {
                  tap();
                  setCategoryId(c.id);
                }}
                className="tg-chip tg-pressable h-8 shrink-0 rounded-full px-3.5 text-[13px] font-medium"
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="space-y-5 px-4 pt-1">
        {!filtered && (
          <div className="tg-section tg-rise flex items-center gap-3 p-3.5">
            <ToneIcon tone="green">
              <Truck className="h-[18px] w-[18px]" />
            </ToneIcon>
            <div className="min-w-0">
              <p className="text-[15px] font-semibold leading-tight">{t('payWhenItArrives')}</p>
              <p className="tg-hint mt-0.5 text-[13px] leading-snug">{t('orderNowNothingIs')}</p>
            </div>
          </div>
        )}

        {shops.length > 1 && (
          <section aria-label={t('shops')}>
            <h2 className="tg-section-title">{t('shops')}</h2>
            <div className="tg-no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
              {shops.map((m) => {
                const active = merchantId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => {
                      tap();
                      setMerchantId(active ? '' : m.id);
                    }}
                    className="tg-pressable flex w-[72px] shrink-0 flex-col items-center gap-1.5"
                  >
                    <span
                      className={cn(
                        'flex h-14 w-14 items-center justify-center rounded-full text-lg font-bold',
                        active ? 'tg-primary-button' : 'tg-section',
                      )}
                      style={
                        active ? undefined : { boxShadow: 'inset 0 0 0 1px var(--tg-separator)' }
                      }
                      aria-hidden
                    >
                      {initials(m.name)}
                    </span>
                    <span
                      className={cn('w-full truncate text-center text-xs', !active && 'tg-hint')}
                    >
                      {m.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        <section aria-live="polite">
          <div className="flex items-center justify-between gap-3">
            <h2 className="tg-section-title truncate">{heading}</h2>
            {filtered ? (
              <button
                type="button"
                onClick={clearFilters}
                className="tg-link shrink-0 pb-1.5 text-[13px] font-medium"
              >
                {t('clear')}
              </button>
            ) : null}
          </div>

          {shop && (
            <div className="mb-3">
              <button
                type="button"
                onClick={() => setMerchantId('')}
                className="tg-chip inline-flex h-8 items-center gap-1.5 rounded-full pl-3 pr-2 text-[13px] font-medium"
                data-active="true"
                aria-label={t('showingOnlyShowAll', { name: shop.name })}
              >
                <Store className="h-3.5 w-3.5" />
                {shop.name}
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {error && !data ? (
            <EmptyState
              tone="red"
              icon={<RefreshCw className="h-7 w-7" />}
              title={t('couldnTLoadThe')}
              text={error}
              action={
                <button
                  type="button"
                  onClick={() => setAttempt((n) => n + 1)}
                  className="tg-primary-button tg-pressable h-11 w-full rounded-xl text-[15px] font-semibold"
                >
                  {t('tryAgain')}
                </button>
              }
            />
          ) : loading && !data ? (
            <div className="grid grid-cols-2 gap-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="tg-section overflow-hidden">
                  <Skeleton className="aspect-square rounded-none" />
                  <div className="space-y-2 p-3">
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-4 w-2/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : data && data.items.length === 0 ? (
            filtered ? (
              <EmptyState
                icon={<SearchX className="h-7 w-7" />}
                title={t('nothingFound')}
                text={t('tryAnotherWordOr')}
                action={
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="tg-secondary-button tg-pressable h-11 w-full rounded-xl text-[15px] font-semibold"
                  >
                    {t('clearFilters')}
                  </button>
                }
              />
            ) : (
              <EmptyState
                icon={<Store className="h-7 w-7" />}
                title={t('theShelvesAreEmpty')}
                text={t('noProductsAreAvailable')}
              />
            )
          ) : (
            <div
              className={cn('grid grid-cols-2 gap-3 transition-opacity', loading && 'opacity-60')}
            >
              {data?.items.map((item, i) => (
                <ItemCard key={item.id} item={item} eager={i < 4} />
              ))}
            </div>
          )}
        </section>
      </div>

      <TgTabs />
    </div>
  );
}

function shopsOf(items: CatalogItem[]): CatalogResponse['merchants'] {
  const byId = new Map(items.map((item) => [item.merchant.id, item.merchant]));
  return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (
    (words.length > 1 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? '?').slice(0, 2)) || '?'
  ).toUpperCase();
}

function ItemCard({ item, eager }: { item: CatalogItem; eager: boolean }) {
  const t = useTranslations('telegram.catalogScreen');
  // The merchant's Amharic name in Amharic, when they entered one.
  const name = itemName(item, useLocale());
  const hasDiscount = item.discountedPrice != null && item.discountedPrice < item.price;
  const price = hasDiscount ? item.discountedPrice! : item.price;
  return (
    <Link
      href={`/tg/items/${item.id}`}
      className="tg-section tg-pressable block overflow-hidden"
      aria-label={
        item.inStock
          ? t('itemLabel', { name, price: formatEtb(price) })
          : t('itemLabelSoldOut', { name, price: formatEtb(price) })
      }
    >
      <div className="relative">
        <ItemImage
          src={item.image}
          alt=""
          eager={eager}
          className={cn('aspect-square', !item.inStock && 'opacity-50')}
        />
        {item.bestDiscount && hasDiscount && (
          <span className="absolute left-2 top-2 rounded-full bg-[#d92d20] px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
            {item.bestDiscount.type === 'PERCENTAGE' ? `−${item.bestDiscount.value}%` : t('sale')}
          </span>
        )}
        {!item.inStock && (
          <span className="absolute bottom-2 left-2 rounded-full bg-black/75 px-2 py-0.5 text-[11px] font-semibold text-white">
            {t('soldOut')}
          </span>
        )}
      </div>
      <div className="p-3">
        <p className="tg-hint truncate text-[12px]">{item.merchant.name}</p>
        <p className="mt-0.5 line-clamp-2 min-h-[2.5em] text-[14px] font-medium leading-[1.25]">
          {name}
        </p>
        <p className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
          <Price amount={price} className="text-[15px] font-bold" />
          {hasDiscount && (
            <s className="tg-hint text-[12px] tabular-nums">{formatEtb(item.price)}</s>
          )}
        </p>
      </div>
    </Link>
  );
}
