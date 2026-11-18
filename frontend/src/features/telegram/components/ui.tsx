'use client';

import { useTranslations } from 'next-intl';
import { Minus, Package, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { intlLocale } from '@/shared/lib/format';

/**
 * The Mini App's building blocks, styled by tg.css from the user's Telegram
 * theme: grouped sections on the page background, as in Telegram's own screens.
 */

export type Tone = 'green' | 'amber' | 'blue' | 'red' | 'brand' | 'neutral';

export function Section({
  title,
  action,
  children,
  className,
  bodyClassName,
}: Readonly<{
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}>) {
  return (
    <section className={className}>
      {title || action ? (
        <div className="flex items-end justify-between gap-3">
          {title ? <h2 className="tg-section-title">{title}</h2> : <span />}
          {action ? <div className="pb-1.5">{action}</div> : null}
        </div>
      ) : null}
      <div className={cn('tg-section overflow-hidden', bodyClassName)}>{children}</div>
    </section>
  );
}

/** A coloured label: order and payment states. */
export function Pill({
  tone = 'neutral',
  children,
  className,
}: Readonly<{ tone?: Tone; children: ReactNode; className?: string }>) {
  return (
    <span
      data-tone={tone}
      className={cn(
        'tg-tone tg-pill inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A round icon on a soft tone, leading a note or a list row. */
export function ToneIcon({
  tone = 'neutral',
  children,
  className,
}: Readonly<{ tone?: Tone; children: ReactNode; className?: string }>) {
  return (
    <span
      data-tone={tone}
      aria-hidden
      className={cn(
        'tg-tone tg-tone-soft tg-tone-text flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: Readonly<{ className?: string }>) {
  return <div className={cn('tg-skeleton rounded-xl', className)} aria-hidden />;
}

/**
 * An item photo, resized and cached by the backend's image route, with a
 * placeholder when the item has none (the catalogue cannot tell: the URL 404s).
 */
export function ItemImage({
  src,
  alt,
  className,
  eager,
}: Readonly<{ src: string | null; alt: string; className?: string; eager?: boolean }>) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <div className={cn('tg-fill relative overflow-hidden', className)}>
      {src && failedSrc !== src ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className="h-full w-full object-cover"
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <div className="tg-hint flex h-full w-full items-center justify-center" aria-hidden>
          <Package className="h-1/4 max-h-14 w-1/4 max-w-14" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

export function Stepper({
  value,
  onChange,
  max,
  decreaseLabel,
  increaseLabel,
}: Readonly<{
  value: number;
  onChange: (value: number) => void;
  max: number;
  decreaseLabel?: string;
  increaseLabel?: string;
}>) {
  const t = useTranslations('telegram.ui');
  const button =
    'tg-pressable flex h-9 w-9 items-center justify-center rounded-full disabled:opacity-35';
  return (
    <div className="tg-fill inline-flex items-center rounded-full p-0.5">
      <button
        type="button"
        className={button}
        onClick={() => onChange(Math.max(1, value - 1))}
        disabled={value <= 1}
        aria-label={decreaseLabel ?? t('decreaseQuantity')}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span
        className="min-w-8 text-center text-[15px] font-semibold tabular-nums"
        aria-live="polite"
      >
        {value}
      </span>
      <button
        type="button"
        className={button}
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label={increaseLabel ?? t('increaseQuantity')}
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
  tone = 'brand',
}: Readonly<{
  icon: ReactNode;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  tone?: Tone;
}>) {
  return (
    <div className="tg-rise flex flex-col items-center px-6 py-12 text-center">
      <span
        data-tone={tone}
        aria-hidden
        className="tg-tone tg-tone-soft tg-tone-text mb-4 flex h-16 w-16 items-center justify-center rounded-full"
      >
        {icon}
      </span>
      <p className="text-[17px] font-semibold">{title}</p>
      {text ? <p className="tg-hint mt-1.5 max-w-xs text-sm leading-relaxed">{text}</p> : null}
      {action ? <div className="mt-5 w-full max-w-xs">{action}</div> : null}
    </div>
  );
}

/** A label–value line in a summary (totals, references). */
export function SummaryRow({
  label,
  value,
  strong,
  className,
}: Readonly<{ label: ReactNode; value: ReactNode; strong?: boolean; className?: string }>) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4',
        strong ? 'text-[17px] font-semibold' : 'text-[15px]',
        className,
      )}
    >
      <span className={strong ? undefined : 'tg-hint'}>{label}</span>
      <span className="text-right tabular-nums">{value}</span>
    </div>
  );
}

/** "12,712.50 ETB" with the currency set smaller. */
export function Price({ amount, className }: Readonly<{ amount: number; className?: string }>) {
  const text = formatEtb(amount);
  const space = text.lastIndexOf(' ');
  const [number, currency] = space > 0 ? [text.slice(0, space), text.slice(space + 1)] : [text, ''];
  return (
    <span className={cn('tabular-nums', className)}>
      {number}
      <span className="ml-1 text-[0.72em] font-semibold opacity-70">{currency}</span>
    </span>
  );
}

/** "Oct 30" this year, "Oct 30, 2025" otherwise. */
export function shortDate(value: string | Date, locale = 'en'): string {
  const date = new Date(value);
  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString(intlLocale(locale), {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  });
}

/** "Oct 30, 2:39 PM". */
export function dateTime(value: string | Date, locale = 'en'): string {
  return new Date(value).toLocaleString(intlLocale(locale), {
    month: 'short',
    day: 'numeric',
    year: new Date(value).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
