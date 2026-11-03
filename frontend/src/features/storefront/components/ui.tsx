'use client';

import { Minus, Package, Plus } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { formatAmount, initials, tintFor } from '../lib/format';

/** The web shop's own look: rounded, warm, NIB gold for the main action. */
const BUTTON_BASE =
  'inline-flex items-center justify-center gap-2 rounded-full text-sm font-semibold transition select-none ' +
  'active:scale-[.98] disabled:pointer-events-none disabled:opacity-50 ' +
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep focus-visible:ring-offset-2';

export const buttonClass = {
  primary: `${BUTTON_BASE} h-11 px-6 bg-shop text-stone-900 shadow-sm hover:bg-shop-dark`,
  brown: `${BUTTON_BASE} h-11 px-6 bg-secondary text-secondary-foreground shadow-sm hover:bg-secondary-hover`,
  dark: `${BUTTON_BASE} h-11 px-6 bg-stone-900 text-white hover:bg-stone-800`,
  outline: `${BUTTON_BASE} h-11 px-6 border border-stone-300 bg-white text-stone-900 hover:bg-stone-50`,
  ghost: `${BUTTON_BASE} h-10 px-4 text-stone-700 hover:bg-stone-100`,
  danger: `${BUTTON_BASE} h-11 px-6 text-red-700 hover:bg-red-50`,
};

export const cardClass =
  'rounded-3xl bg-white ring-1 ring-stone-200/80 shadow-[0_1px_2px_rgba(28,25,23,0.04)]';

/** An amount in the customer's language: "1,250.00 ETB" / "1,250.00 ብር". */
export function Money({ amount, className }: Readonly<{ amount: number; className?: string }>) {
  const t = useTranslations('storefront');
  return (
    <span className={cn('tabular-nums', className)}>
      {t('money', { amount: formatAmount(amount) })}
    </span>
  );
}

export function useMoney() {
  const t = useTranslations('storefront');
  return (amount: number) => t('money', { amount: formatAmount(amount) });
}

/**
 * An item photo, served resized and cached by the backend's image route (so
 * not through next/image), with a placeholder when there is none.
 */
export function StoreImage({
  src,
  alt,
  className,
  imgClassName,
  eager,
}: Readonly<{
  src: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
  eager?: boolean;
}>) {
  // The catalogue does not know whether an item has a photo: a missing one 404s.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <div className={cn('relative overflow-hidden bg-stone-100', className)}>
      {src && failedSrc !== src ? (
        // eslint-disable-next-line @next/next/no-img-element -- resized and cached by the backend
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className={cn('h-full w-full object-cover', imgClassName)}
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-stone-300" aria-hidden>
          <Package className="h-1/4 max-h-16 w-1/4 max-w-16" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

/**
 * A shop's logo on white (whole, whatever its shape), or its initials on a
 * stable tint when it has none or it fails to load. Size, corners and the
 * initials' text size come from `className`.
 */
export function ShopLogo({
  name,
  logo,
  className,
}: Readonly<{ name: string; logo?: string | null; className?: string }>) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (logo && failedSrc !== logo) {
    return (
      <span
        className={cn(
          'flex shrink-0 items-center justify-center overflow-hidden bg-white ring-1 ring-inset ring-stone-200',
          className,
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- resized and cached by the backend */}
        <img
          src={logo}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-contain p-[6%]"
          onError={() => setFailedSrc(logo)}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center font-bold',
        tintFor(name),
        className,
      )}
    >
      {initials(name)}
    </span>
  );
}

export function QuantityStepper({
  value,
  onChange,
  max,
  size = 'md',
}: Readonly<{
  value: number;
  onChange: (value: number) => void;
  max: number;
  size?: 'sm' | 'md';
}>) {
  const t = useTranslations('storefront.cart');
  const box = size === 'sm' ? 'h-8 w-8' : 'h-10 w-10';
  return (
    <div className="inline-flex items-center rounded-full bg-stone-100 p-1">
      <button
        type="button"
        className={cn(
          box,
          'flex items-center justify-center rounded-full text-stone-700 transition hover:bg-white disabled:opacity-35',
        )}
        onClick={() => onChange(value - 1)}
        disabled={value <= 1}
        aria-label={t('decrease')}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span
        className={cn('min-w-8 text-center font-semibold tabular-nums', size === 'sm' && 'text-sm')}
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className={cn(
          box,
          'flex items-center justify-center rounded-full text-stone-700 transition hover:bg-white disabled:opacity-35',
        )}
        onClick={() => onChange(value + 1)}
        disabled={value >= max}
        aria-label={t('increase')}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  text,
  action,
}: Readonly<{ icon: ReactNode; title: string; text?: string; action?: ReactNode }>) {
  return (
    <div className="store-rise flex flex-col items-center px-6 py-16 text-center">
      <div className="mb-5 flex h-20 w-20 items-center justify-center rounded-full bg-shop-soft text-shop-deep">
        {icon}
      </div>
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      {text ? <p className="mt-1.5 max-w-sm text-sm text-stone-600">{text}</p> : null}
      {action ? <div className="mt-6">{action}</div> : null}
    </div>
  );
}

/** A section heading with an optional "see all" link or control on the right. */
export function SectionTitle({
  title,
  subtitle,
  action,
}: Readonly<{ title: string; subtitle?: string; action?: ReactNode }>) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-stone-900 sm:text-2xl">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-sm text-stone-500">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}
