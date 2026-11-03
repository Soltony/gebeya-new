'use client';

import { ArrowRight, Loader2, Search, Tag, X } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { cn } from '@/shared/lib/cn';
import { useCatalog } from '../hooks/use-storefront';
import { discountPercent } from '../lib/format';
import { itemHref } from './product-card';
import { Money, ShopLogo, StoreImage } from './ui';

const DEBOUNCE_MS = 250;
const MIN_LENGTH = 2;

type Suggestion =
  | {
      kind: 'item';
      id: string;
      href: string;
      label: string;
      image: string | null;
      price: number;
      shop: string;
    }
  | { kind: 'category'; id: string; href: string; label: string }
  | { kind: 'shop'; id: string; href: string; label: string; logo: string | null }
  | { kind: 'all'; id: 'all'; href: string; label: string };

const searchHref = (query: string) => `/store/search?q=${encodeURIComponent(query)}`;

/** Search with instant suggestions: products, categories and shops as you type. */
export function SearchBox({
  className,
  autoFocus,
}: Readonly<{ className?: string; autoFocus?: boolean }>) {
  const t = useTranslations('storefront.search');
  const router = useRouter();
  const params = useSearchParams();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState(() => params.get('q') ?? '');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  // Follow the URL (e.g. back/forward between searches).
  const urlQuery = params.get('q') ?? '';
  useEffect(() => setQuery(urlQuery), [urlQuery]);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const searching = open && debounced.length >= MIN_LENGTH;
  const { data, isFetching } = useCatalog(searching ? { search: debounced } : {});

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!searching || !data) return [];
    const needle = debounced.toLowerCase();
    const items = data.items.slice(0, 5).map<Suggestion>((item) => ({
      kind: 'item',
      id: item.id,
      href: itemHref(item.id),
      label: item.name,
      image: item.image,
      price: discountPercent(item.price, item.discountedPrice) ? item.discountedPrice! : item.price,
      shop: item.merchant.name,
    }));
    const categories = data.categories
      .filter((c) => c.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .map<Suggestion>((c) => ({
        kind: 'category',
        id: c.id,
        href: `/store/search?category=${encodeURIComponent(c.id)}`,
        label: c.name,
      }));
    const shops = data.merchants
      .filter((m) => m.name.toLowerCase().includes(needle))
      .slice(0, 3)
      .map<Suggestion>((m) => ({
        kind: 'shop',
        id: m.id,
        href: `/store/search?shop=${encodeURIComponent(m.id)}`,
        label: m.name,
        logo: m.logo ?? null,
      }));
    return [
      ...items,
      ...categories,
      ...shops,
      {
        kind: 'all',
        id: 'all',
        href: searchHref(debounced),
        label: t('seeAll', { query: debounced }),
      },
    ];
  }, [searching, data, debounced, t]);

  useEffect(() => setActive(-1), [debounced]);

  const go = (href: string) => {
    setOpen(false);
    inputRef.current?.blur();
    router.push(href);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' && suggestions.length) {
      event.preventDefault();
      setOpen(true);
      setActive((i) => (i + 1) % suggestions.length);
    } else if (event.key === 'ArrowUp' && suggestions.length) {
      event.preventDefault();
      setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
    } else if (event.key === 'Escape') {
      setOpen(false);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = suggestions[active];
      if (chosen) go(chosen.href);
      else if (query.trim()) go(searchHref(query.trim()));
    }
  };

  const groups: Array<{ title: string; kind: Suggestion['kind'] }> = [
    { title: t('products'), kind: 'item' },
    { title: t('categories'), kind: 'category' },
    { title: t('shops'), kind: 'shop' },
  ];
  const showPanel = searching && suggestions.length > 0;

  return (
    <div className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-stone-400" />
        <input
          ref={inputRef}
          type="search"
          role="combobox"
          aria-expanded={showPanel}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label={t('label')}
          autoFocus={autoFocus}
          value={query}
          placeholder={t('placeholder')}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={onKeyDown}
          enterKeyHint="search"
          className="h-11 w-full rounded-full border border-stone-200 bg-stone-100/80 pl-11 pr-10 text-sm text-stone-900 outline-none transition placeholder:text-stone-500 focus:border-shop-deep focus:bg-white focus:ring-4 focus:ring-shop/20 [&::-webkit-search-cancel-button]:hidden"
        />
        {isFetching && searching ? (
          <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-stone-400" />
        ) : query ? (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              inputRef.current?.focus();
            }}
            aria-label={t('clear')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-stone-400 hover:bg-stone-200 hover:text-stone-700"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {showPanel ? (
        <div
          id={listId}
          role="listbox"
          className="store-rise absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] overflow-y-auto rounded-3xl bg-white p-2 shadow-2xl ring-1 ring-stone-900/10"
          onMouseDown={(e) => e.preventDefault()}
        >
          {groups.map(({ title, kind }) => {
            const entries = suggestions
              .map((s, index) => ({ s, index }))
              .filter(({ s }) => s.kind === kind);
            if (!entries.length) return null;
            return (
              <div key={kind} className="py-1">
                <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400">
                  {title}
                </p>
                {entries.map(({ s, index }) => (
                  <button
                    key={`${s.kind}-${s.id}`}
                    id={`${listId}-${index}`}
                    type="button"
                    role="option"
                    aria-selected={active === index}
                    onClick={() => go(s.href)}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      'flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm text-stone-800',
                      active === index && 'bg-shop-soft/70',
                    )}
                  >
                    {s.kind === 'item' ? (
                      <>
                        <StoreImage
                          src={s.image}
                          alt=""
                          className="h-10 w-10 shrink-0 rounded-lg"
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{s.label}</span>
                          <span className="block truncate text-xs text-stone-500">{s.shop}</span>
                        </span>
                        <Money amount={s.price} className="shrink-0 text-xs font-semibold" />
                      </>
                    ) : (
                      <>
                        {s.kind === 'shop' ? (
                          <ShopLogo
                            name={s.label}
                            logo={s.logo}
                            className="h-10 w-10 rounded-lg text-xs"
                          />
                        ) : (
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-stone-100 text-stone-500">
                            <Tag className="h-4 w-4" />
                          </span>
                        )}
                        <span className="truncate font-medium">{s.label}</span>
                      </>
                    )}
                  </button>
                ))}
              </div>
            );
          })}
          {suggestions
            .map((s, index) => ({ s, index }))
            .filter(({ s }) => s.kind === 'all')
            .map(({ s, index }) => (
              <button
                key="all"
                id={`${listId}-${index}`}
                type="button"
                role="option"
                aria-selected={active === index}
                onClick={() => go(s.href)}
                onMouseEnter={() => setActive(index)}
                className={cn(
                  'mt-1 flex w-full items-center justify-between rounded-2xl border-t border-stone-100 px-3 py-3 text-sm font-semibold text-secondary',
                  active === index && 'bg-shop-soft/70',
                )}
              >
                <span className="truncate">{s.label}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            ))}
        </div>
      ) : null}
    </div>
  );
}
