'use client';

import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { toast } from '@/shared/ui/toaster';
import { useCart } from '../lib/cart-store';
import { discountPercent, isNew } from '../lib/format';
import type { CatalogItem } from '../types';
import { Money, StoreImage } from './ui';

export const itemHref = (id: string) => `/store/items/${encodeURIComponent(id)}`;

/** Puts an item without options in the cart straight from a card. */
export function useQuickAdd() {
  const t = useTranslations('storefront.item');
  const add = useCart((s) => s.add);
  const openCart = useCart((s) => s.setDrawerOpen);
  return (item: CatalogItem) => {
    add({
      itemId: item.id,
      name: item.name,
      image: item.image,
      merchant: item.merchant,
      unitPrice: item.discountedPrice ?? item.price,
      options: [],
      quantity: 1,
      maxQuantity: null,
    });
    toast.success(t('added'), {
      description: item.name,
      action: { label: t('viewCart'), onClick: () => openCart(true) },
    });
  };
}

export function ProductCard({
  item,
  className,
  eager,
}: Readonly<{ item: CatalogItem; className?: string; eager?: boolean }>) {
  const t = useTranslations('storefront.product');
  const quickAdd = useQuickAdd();
  const percent = discountPercent(item.price, item.discountedPrice);
  const price = percent ? item.discountedPrice! : item.price;
  const href = itemHref(item.id);

  return (
    <article className={cn('group relative', className)}>
      <div className="relative">
        <Link href={href} tabIndex={-1} aria-hidden>
          <StoreImage
            src={item.image}
            alt=""
            eager={eager}
            className={cn('aspect-square rounded-2xl', !item.inStock && 'opacity-60 grayscale')}
            imgClassName="transition duration-500 ease-out group-hover:scale-105"
          />
        </Link>
        <div className="pointer-events-none absolute left-2 top-2 flex flex-col items-start gap-1">
          {percent ? (
            <span className="rounded-full bg-red-600 px-2 py-0.5 text-[11px] font-bold text-white shadow-sm">
              {t('off', { percent })}
            </span>
          ) : null}
          {isNew(item.createdAt) && item.inStock ? (
            <span className="rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-semibold text-stone-800 shadow-sm">
              {t('new')}
            </span>
          ) : null}
        </div>
        {!item.inStock ? (
          <span className="pointer-events-none absolute inset-x-2 bottom-2 rounded-full bg-stone-900/80 py-1 text-center text-[11px] font-semibold text-white">
            {t('soldOut')}
          </span>
        ) : null}
        {item.inStock && !item.hasOptions ? (
          <button
            type="button"
            onClick={() => quickAdd(item)}
            aria-label={t('quickAdd', { name: item.name })}
            className="absolute bottom-2 right-2 flex h-10 w-10 items-center justify-center rounded-full bg-white text-stone-900 shadow-md ring-1 ring-stone-900/5 transition hover:bg-shop focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep active:scale-90 sm:translate-y-1 sm:opacity-0 sm:group-hover:translate-y-0 sm:group-hover:opacity-100 sm:focus-visible:translate-y-0 sm:focus-visible:opacity-100"
          >
            <Plus className="h-5 w-5" />
          </button>
        ) : null}
      </div>
      <Link href={href} className="mt-2.5 block space-y-0.5 px-0.5 focus-visible:outline-none">
        <h3 className="line-clamp-2 text-sm font-medium leading-snug text-stone-900 group-hover:underline group-hover:decoration-shop group-hover:decoration-2 group-hover:underline-offset-4">
          {item.name}
        </h3>
        <p className="truncate text-xs text-stone-500">{item.merchant.name}</p>
        <p className="flex flex-wrap items-baseline gap-x-1.5 pt-1">
          <Money amount={price} className="text-[15px] font-bold text-stone-900" />
          {percent ? (
            <Money amount={item.price} className="text-xs text-stone-400 line-through" />
          ) : null}
        </p>
      </Link>
    </article>
  );
}

export function ProductGrid({
  items,
  loading,
  skeletons = 10,
}: Readonly<{ items: CatalogItem[]; loading?: boolean; skeletons?: number }>) {
  if (loading && items.length === 0) {
    return (
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: skeletons }, (_, i) => (
          <ProductSkeleton key={i} />
        ))}
      </div>
    );
  }
  return (
    <div
      className={cn(
        'grid grid-cols-2 gap-x-3 gap-y-6 transition-opacity sm:grid-cols-3 sm:gap-x-4 lg:grid-cols-4 xl:grid-cols-5',
        loading && 'opacity-60',
      )}
    >
      {items.map((item, i) => (
        <ProductCard key={item.id} item={item} eager={i < 4} />
      ))}
    </div>
  );
}

export function ProductSkeleton({ className }: Readonly<{ className?: string }>) {
  return (
    <div className={cn('animate-pulse', className)} aria-hidden>
      <div className="aspect-square rounded-2xl bg-stone-200/70" />
      <div className="mt-3 h-3.5 w-4/5 rounded bg-stone-200/70" />
      <div className="mt-2 h-3 w-1/2 rounded bg-stone-200/70" />
      <div className="mt-3 h-4 w-1/3 rounded bg-stone-200/70" />
    </div>
  );
}

/** A horizontally scrolling row (swipe on phones, arrows on wide screens when it overflows). */
export function Rail({ children, label }: Readonly<{ children: ReactNode; label: string }>) {
  const ref = useRef<HTMLDivElement>(null);
  const t = useTranslations('storefront.nav');
  const [edges, setEdges] = useState({ back: false, forward: false });

  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const back = el.scrollLeft > 4;
    const forward = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setEdges((e) => (e.back === back && e.forward === forward ? e : { back, forward }));
  }, []);
  // After every render (the items may have changed) and whenever the row is resized.
  useEffect(measure);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure]);

  const scroll = (direction: 1 | -1) => {
    const el = ref.current;
    if (el) el.scrollBy({ left: direction * el.clientWidth * 0.85, behavior: 'smooth' });
  };
  const arrow =
    'absolute top-[38%] z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white text-stone-800 shadow-lg ring-1 ring-stone-900/5 transition hover:bg-shop md:flex';
  return (
    <div className="relative">
      <div
        ref={ref}
        role="list"
        aria-label={label}
        onScroll={measure}
        className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:scroll-px-6 sm:gap-4 sm:px-6"
      >
        {children}
      </div>
      {edges.back ? (
        <button
          type="button"
          className={cn(arrow, '-left-4')}
          onClick={() => scroll(-1)}
          aria-label={t('scrollBack')}
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
      ) : null}
      {edges.forward ? (
        <button
          type="button"
          className={cn(arrow, '-right-4')}
          onClick={() => scroll(1)}
          aria-label={t('scrollForward')}
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      ) : null}
    </div>
  );
}

export function RailItem({ children, wide }: Readonly<{ children: ReactNode; wide?: boolean }>) {
  return (
    <div
      role="listitem"
      className={cn('shrink-0 snap-start', wide ? 'w-64 sm:w-72' : 'w-40 sm:w-48')}
    >
      {children}
    </div>
  );
}
