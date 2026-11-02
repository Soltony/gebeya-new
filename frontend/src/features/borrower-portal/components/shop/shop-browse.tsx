'use client';

/* Moved from gebeya/src/components/shop/shop-browse.tsx; imports adapted to AppCore. */
import { useState, useEffect, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  ChevronRight,
  CreditCard,
  PlayCircle,
  RefreshCw,
  Search,
  SearchX,
  Store,
  Truck,
  X,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { bffFetch } from '@/infrastructure/api/bff-fetch';
import { EarnLink } from '@/features/affiliates/components/earn/earn-link';
import { ReferralCodeCard } from '@/features/affiliates/components/earn/referral-code-card';
import {
  MiniHeader,
  MiniTabBar,
  miniHref,
} from '@/features/borrower-portal/components/mini/mini-shell';
import {
  btn,
  card,
  EmptyState,
  firstImage,
  ItemPhoto,
  Money,
  SectionHeading,
  Skeleton,
} from '@/features/borrower-portal/components/mini/ui';

const MAX_VISIBLE_MERCHANTS = 8;
const NEW_ITEM_DAYS = 7;
const SEARCH_DEBOUNCE_MS = 300;

export function ShopBrowse({ hasActiveLoan = false }: { hasActiveLoan?: boolean } = {}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const borrowerId = searchParams?.get('borrowerId') || '';

  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [merchants, setMerchants] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [merchantSearch, setMerchantSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [merchantId, setMerchantId] = useState(searchParams?.get('merchantId') || '');
  const [showAllMerchants, setShowAllMerchants] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search.trim()), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams();
    if (debouncedSearch) params.set('search', debouncedSearch);
    if (categoryId) params.set('categoryId', categoryId);
    if (merchantId) params.set('merchantId', merchantId);
    setLoading(true);
    bffFetch(`/api/shop?${params}`)
      .then((r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((d) => {
        if (cancelled) return;
        setItems(d.items || []);
        if (d.categories) setCategories(d.categories);
        if (d.merchants) setMerchants(d.merchants);
        setError(false);
        setLoaded(true);
      })
      .catch(() => !cancelled && setError(true))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [debouncedSearch, categoryId, merchantId, attempt]);

  const handleSelect = (itemId: string) => {
    router.push(miniHref('/loan', borrowerId, { itemId, qty: '1' }));
  };

  const isNewItem = (item: any) => {
    if (!item.createdAt) return false;
    const created = new Date(item.createdAt);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - NEW_ITEM_DAYS);
    return created >= cutoff;
  };

  const sortedItems = useMemo(() => {
    return [...items].sort((a, b) => {
      const aNew = isNewItem(a) ? 1 : 0;
      const bNew = isNewItem(b) ? 1 : 0;
      if (bNew !== aNew) return bNew - aNew;
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [items]);

  const groupedItems = useMemo(() => {
    if (!merchantId) return null;
    const groups: Record<string, { name: string; items: any[] }> = {};
    for (const item of sortedItems) {
      const catName = item.category?.name || 'Other';
      const catId = item.category?.id || 'uncategorized';
      if (!groups[catId]) groups[catId] = { name: catName, items: [] };
      groups[catId].items.push(item);
    }
    return Object.values(groups);
  }, [sortedItems, merchantId]);

  const filteredMerchants = useMemo(() => {
    const query = merchantSearch.trim().toLowerCase();
    if (!query) return merchants;
    return merchants.filter((merchant) => merchant.name?.toLowerCase().includes(query));
  }, [merchantSearch, merchants]);

  const visibleMerchants = showAllMerchants
    ? filteredMerchants
    : filteredMerchants.slice(0, MAX_VISIBLE_MERCHANTS);
  const selectedMerchant = merchants.find((m) => m.id === merchantId);
  const selectedCategory = categories.find((c) => c.id === categoryId);
  const filtered = Boolean(debouncedSearch || categoryId || merchantId);

  const clearFilters = () => {
    setSearch('');
    setDebouncedSearch('');
    setCategoryId('');
    setMerchantId('');
  };

  const heading = debouncedSearch
    ? `Results for “${debouncedSearch}”`
    : selectedMerchant
      ? selectedMerchant.name
      : (selectedCategory?.name ?? 'All products');

  return (
    <div className="flex min-h-dvh flex-col">
      <MiniHeader brand right={<EarnLink borrowerId={borrowerId} />}>
        <div className="relative">
          <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-stone-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSearch('');
            }}
            placeholder="Search products"
            aria-label="Search products"
            inputMode="search"
            enterKeyHint="search"
            className="h-11 w-full rounded-full border border-stone-200 bg-stone-100/80 pl-11 pr-11 text-[15px] text-stone-900 outline-none transition placeholder:text-stone-400 focus:border-shop-deep focus:bg-white focus:ring-2 focus:ring-shop/30"
          />
          {search ? (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full text-stone-500 hover:bg-stone-200"
            >
              <X className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </MiniHeader>

      <main className="mx-auto w-full max-w-2xl flex-1 space-y-6 px-4 pb-6 pt-4">
        {hasActiveLoan && (
          <Link
            href={miniHref('/loan', borrowerId)}
            className="mini-pressable mini-rise flex items-center gap-3 rounded-3xl bg-stone-900 p-4 text-white shadow-sm"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-shop text-stone-900">
              <CreditCard className="h-5 w-5" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">You have an active loan</span>
              <span className="block text-[13px] text-white/70">See your balance and repay</span>
            </span>
            <ChevronRight className="h-5 w-5 shrink-0 text-white/70" />
          </Link>
        )}

        <ReferralCodeCard />

        {!filtered && !hasActiveLoan && (
          <div className="mini-rise grid grid-cols-2 gap-3">
            <ValueCard
              icon={<CreditCard className="h-[18px] w-[18px]" />}
              title="Pay later"
              text="Spread the cost with a loan"
            />
            <ValueCard
              icon={<Truck className="h-[18px] w-[18px]" />}
              title="Pay on delivery"
              text="Nothing to pay upfront"
            />
          </div>
        )}

        {categories.length > 0 && (
          <div
            className="mini-no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4"
            role="group"
            aria-label="Categories"
          >
            {[{ id: '', name: 'All' }, ...categories].map((c) => {
              const active = categoryId === c.id;
              return (
                <button
                  key={c.id || 'all'}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCategoryId(active && c.id ? '' : c.id)}
                  className={cn(
                    'mini-pressable h-9 shrink-0 rounded-full px-4 text-sm font-medium',
                    active
                      ? 'bg-stone-900 text-white'
                      : 'bg-white text-stone-700 ring-1 ring-inset ring-stone-200 hover:bg-stone-50',
                  )}
                >
                  {c.name}
                </button>
              );
            })}
          </div>
        )}

        {merchants.length > 0 && (
          <section aria-label="Shops">
            <SectionHeading
              title="Shops"
              action={
                merchants.length > MAX_VISIBLE_MERCHANTS ? (
                  <button
                    type="button"
                    onClick={() => setShowAllMerchants((v) => !v)}
                    className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-shop-deeper"
                  >
                    {showAllMerchants ? 'Show less' : 'See all'}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : null
              }
            />
            {showAllMerchants && (
              <div className="relative mb-3">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
                <input
                  value={merchantSearch}
                  onChange={(e) => setMerchantSearch(e.target.value)}
                  placeholder="Search shops"
                  aria-label="Search shops"
                  className="h-10 w-full rounded-full border border-stone-200 bg-white pl-10 pr-4 text-sm outline-none focus:border-shop-deep focus:ring-2 focus:ring-shop/30"
                />
              </div>
            )}
            <div
              className={
                showAllMerchants
                  ? 'grid grid-cols-4 gap-x-2 gap-y-4 sm:grid-cols-6'
                  : 'mini-no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4'
              }
            >
              {visibleMerchants.map((m) => {
                const active = merchantId === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setMerchantId(active ? '' : m.id)}
                    aria-pressed={active}
                    className={cn(
                      'mini-pressable flex flex-col items-center gap-1.5',
                      showAllMerchants ? 'w-full' : 'w-[76px] shrink-0',
                    )}
                  >
                    <span
                      className={cn(
                        'flex h-16 w-16 items-center justify-center overflow-hidden rounded-full bg-white ring-1 ring-inset',
                        active ? 'ring-2 ring-shop-deep' : 'ring-stone-200',
                      )}
                    >
                      {m.iconUrl ? (
                        <img
                          src={m.iconUrl}
                          alt=""
                          className="h-11 w-11 rounded-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <Store
                          className={cn('h-6 w-6', active ? 'text-shop-deeper' : 'text-stone-400')}
                        />
                      )}
                    </span>
                    <span
                      className={cn(
                        'w-full truncate text-center text-xs font-medium',
                        active ? 'text-stone-900' : 'text-stone-600',
                      )}
                    >
                      {m.name}
                    </span>
                  </button>
                );
              })}
            </div>
            {showAllMerchants && filteredMerchants.length === 0 && (
              <p className="rounded-2xl border border-dashed border-stone-200 bg-white px-4 py-6 text-center text-sm text-stone-500">
                No shops match your search.
              </p>
            )}
          </section>
        )}

        <section aria-live="polite">
          <SectionHeading
            title={heading}
            subtitle={
              loaded && !error
                ? `${sortedItems.length} item${sortedItems.length === 1 ? '' : 's'}`
                : undefined
            }
            action={
              filtered ? (
                <button
                  type="button"
                  onClick={clearFilters}
                  className="shrink-0 text-sm font-semibold text-shop-deeper"
                >
                  Clear
                </button>
              ) : null
            }
          />

          {error && !loaded ? (
            <EmptyState
              tone="red"
              icon={<RefreshCw className="h-8 w-8" />}
              title="We couldn't load the shop"
              text="Check your connection and try again."
              action={
                <button
                  type="button"
                  className={cn(btn.primary, 'w-full')}
                  onClick={() => setAttempt((n) => n + 1)}
                >
                  Try again
                </button>
              }
            />
          ) : !loaded ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className={cn(card, 'overflow-hidden')}>
                  <Skeleton className="aspect-square rounded-none" />
                  <div className="space-y-2 p-3">
                    <Skeleton className="h-3 w-1/2" />
                    <Skeleton className="h-4 w-4/5" />
                    <Skeleton className="h-5 w-2/5" />
                  </div>
                </div>
              ))}
            </div>
          ) : sortedItems.length === 0 ? (
            <EmptyState
              icon={filtered ? <SearchX className="h-8 w-8" /> : <Store className="h-8 w-8" />}
              title={filtered ? 'Nothing found' : 'The shelves are empty'}
              text={
                filtered
                  ? 'Try another word, or clear the filters to see everything.'
                  : 'No products are available yet. Please check back soon.'
              }
              action={
                filtered ? (
                  <button
                    type="button"
                    className={cn(btn.outline, 'w-full')}
                    onClick={clearFilters}
                  >
                    Clear filters
                  </button>
                ) : null
              }
            />
          ) : groupedItems ? (
            <div className={cn('space-y-6', loading && 'opacity-60')}>
              {groupedItems.map((group) => (
                <div key={group.name}>
                  <p className="mb-2 text-[13px] font-semibold text-stone-500">
                    {group.name} · {group.items.length}
                  </p>
                  <ProductGrid items={group.items} isNew={isNewItem} onSelect={handleSelect} />
                </div>
              ))}
            </div>
          ) : (
            <div className={cn(loading && 'opacity-60')}>
              <ProductGrid items={sortedItems} isNew={isNewItem} onSelect={handleSelect} />
            </div>
          )}
        </section>
      </main>

      <MiniTabBar active="shop" borrowerId={borrowerId} />
    </div>
  );
}

function ValueCard({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className={cn(card, 'flex items-center gap-2.5 p-3')}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-shop-soft text-shop-deeper">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block text-[13px] font-semibold leading-tight text-stone-900">
          {title}
        </span>
        <span className="mt-0.5 block text-[12px] leading-snug text-stone-500">{text}</span>
      </span>
    </div>
  );
}

function ProductGrid({
  items,
  isNew,
  onSelect,
}: {
  items: any[];
  isNew: (item: any) => boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {items.map((item, i) => (
        <ShopProductCard
          key={item.id}
          item={item}
          isNew={isNew(item)}
          eager={i < 4}
          onSelect={onSelect}
        />
      ))}
    </div>
  );
}

function ShopProductCard({
  item,
  isNew,
  eager,
  onSelect,
}: {
  item: any;
  isNew: boolean;
  eager: boolean;
  onSelect: (id: string) => void;
}) {
  const hasDiscount =
    item.bestDiscount && item.discountedPrice != null && item.discountedPrice < item.price;
  const price = hasDiscount ? item.discountedPrice : item.price;
  const soldOut = item.inStock === false;
  const payLater = item.sellingOption !== 'DIRECT_ONLY';

  return (
    <div className={cn(card, 'mini-pressable relative overflow-hidden')}>
      <button
        type="button"
        onClick={() => onSelect(item.id)}
        className="block w-full text-left"
        aria-label={`${item.name}${soldOut ? ', sold out' : ''}`}
      >
        <div className="relative">
          <ItemPhoto
            src={firstImage(item.imageUrl)}
            alt=""
            eager={eager}
            className={cn('aspect-square bg-white', soldOut && 'opacity-50')}
          />
          <div className="absolute left-2 top-2 flex flex-col items-start gap-1">
            {item.bestDiscount && (
              <span className="rounded-full bg-[#d92d20] px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
                {item.bestDiscount.type === 'PERCENTAGE' ? `−${item.bestDiscount.value}%` : 'Sale'}
              </span>
            )}
            {isNew && (
              <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
                New
              </span>
            )}
          </div>
          {soldOut && (
            <span className="absolute bottom-2 left-2 rounded-full bg-stone-900/80 px-2 py-0.5 text-[11px] font-semibold text-white">
              Sold out
            </span>
          )}
        </div>
        <div className="p-3">
          <p className="truncate text-[12px] font-medium text-stone-500">{item.merchant?.name}</p>
          <p className="mt-0.5 line-clamp-2 min-h-[2.5em] text-[14px] font-semibold leading-[1.25] text-stone-900">
            {item.name}
          </p>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-1.5">
            <Money
              amount={price}
              className={cn(
                'text-[15px] font-bold',
                hasDiscount ? 'text-red-700' : 'text-stone-900',
              )}
            />
            {hasDiscount && (
              <s className="text-[12px] tabular-nums text-stone-400">
                <Money amount={item.price} />
              </s>
            )}
          </div>
          {payLater && (
            <p className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-shop-soft px-2 py-0.5 text-[11px] font-semibold text-shop-deeper">
              <CreditCard className="h-3 w-3" />
              Pay later
            </p>
          )}
        </div>
      </button>
      {item.videoUrl && (
        <a
          href={item.videoUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Watch a video of ${item.name}`}
          className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 text-stone-800 shadow-sm backdrop-blur-sm"
        >
          <PlayCircle className="h-[18px] w-[18px]" />
        </a>
      )}
    </div>
  );
}
