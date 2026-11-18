'use client';

import { useTranslations } from 'next-intl';
import { Minus, Package, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { formatEtb } from '@/shared/gebeya/lib/order-status';
import { intlLocale } from '@/shared/lib/format';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/shared/shadcn/sheet';

/**
 * The mini app's building blocks, in the web shop's look: rounded white cards
 * on a warm background, NIB gold with dark text for the main action.
 */

const BUTTON_BASE =
  'mini-pressable inline-flex items-center justify-center gap-2 rounded-full font-semibold select-none ' +
  'disabled:pointer-events-none disabled:opacity-45 focus-visible:outline-none ' +
  'focus-visible:ring-2 focus-visible:ring-shop-deep focus-visible:ring-offset-2';

export const btn = {
  primary: `${BUTTON_BASE} h-12 px-6 text-[15px] bg-shop text-stone-900 shadow-sm hover:bg-shop-dark`,
  dark: `${BUTTON_BASE} h-12 px-6 text-[15px] bg-stone-900 text-white hover:bg-stone-800`,
  outline: `${BUTTON_BASE} h-12 px-6 text-[15px] border border-stone-300 bg-white text-stone-900 hover:bg-stone-50`,
  soft: `${BUTTON_BASE} h-10 px-4 text-sm bg-stone-100 text-stone-900 hover:bg-stone-200`,
  ghost: `${BUTTON_BASE} h-10 px-4 text-sm text-stone-700 hover:bg-stone-100`,
  danger: `${BUTTON_BASE} h-12 px-6 text-[15px] text-red-700 hover:bg-red-50`,
  small: `${BUTTON_BASE} h-9 px-4 text-[13px] bg-shop text-stone-900 hover:bg-shop-dark`,
};

export const card =
  'rounded-3xl bg-white ring-1 ring-stone-200/70 shadow-[0_1px_2px_rgba(28,25,23,0.04)]';

/** "12,712.50 ETB" with the currency set smaller. */
export function Money({
  amount,
  className,
}: Readonly<{ amount: number | null | undefined; className?: string }>) {
  const text = formatEtb(Number.isFinite(amount) ? Number(amount) : 0);
  const space = text.lastIndexOf(' ');
  return (
    <span className={cn('tabular-nums', className)}>
      {space > 0 ? text.slice(0, space) : text}
      {space > 0 ? (
        <span className="ml-1 text-[0.7em] font-semibold opacity-60">{text.slice(space + 1)}</span>
      ) : null}
    </span>
  );
}

/** An item photo (a URL or a data URL), with a placeholder when there is none. */
export function ItemPhoto({
  src,
  alt,
  className,
  fit = 'cover',
  eager,
}: Readonly<{
  src: string | null | undefined;
  alt: string;
  className?: string;
  fit?: 'cover' | 'contain';
  eager?: boolean;
}>) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  return (
    <div className={cn('relative overflow-hidden bg-stone-100', className)}>
      {src && failedSrc !== src ? (
        <img
          src={src}
          alt={alt}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className={cn('h-full w-full', fit === 'cover' ? 'object-cover' : 'object-contain')}
          onError={() => setFailedSrc(src)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-stone-300" aria-hidden>
          <Package className="h-1/4 max-h-14 w-1/4 max-w-14" strokeWidth={1.5} />
        </div>
      )}
    </div>
  );
}

export function QuantityStepper({
  value,
  onChange,
  max,
}: Readonly<{ value: number; onChange: (value: number) => void; max: number }>) {
  const t = useTranslations('borrowerPortal.ui');
  const step =
    'flex h-10 w-10 items-center justify-center rounded-full text-stone-700 transition hover:bg-white disabled:opacity-35';
  return (
    <div className="inline-flex items-center rounded-full bg-stone-100 p-1">
      <button
        type="button"
        className={step}
        onClick={() => onChange(Math.max(1, value - 1))}
        disabled={value <= 1}
        aria-label={t('decreaseQuantity')}
      >
        <Minus className="h-4 w-4" />
      </button>
      <span className="min-w-8 text-center font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button
        type="button"
        className={step}
        onClick={() => onChange(Math.min(max, value + 1))}
        disabled={value >= max}
        aria-label={t('increaseQuantity')}
      >
        <Plus className="h-4 w-4" />
      </button>
    </div>
  );
}

export type Tone = 'green' | 'amber' | 'blue' | 'red' | 'brand' | 'neutral';

const TONES: Record<Tone, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/15',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  blue: 'bg-sky-50 text-sky-800 ring-sky-600/15',
  red: 'bg-red-50 text-red-700 ring-red-600/15',
  brand: 'bg-shop-soft text-shop-deeper ring-shop-deep/20',
  neutral: 'bg-stone-100 text-stone-700 ring-stone-500/15',
};

export function Pill({
  tone = 'neutral',
  children,
  className,
}: Readonly<{ tone?: Tone; children: ReactNode; className?: string }>) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ring-1 ring-inset',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

/** A round icon on a soft tone, leading a note or a row. */
export function ToneIcon({
  tone = 'neutral',
  children,
  className,
}: Readonly<{ tone?: Tone; children: ReactNode; className?: string }>) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex h-10 w-10 shrink-0 items-center justify-center rounded-full ring-1 ring-inset',
        TONES[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Skeleton({ className }: Readonly<{ className?: string }>) {
  return <div className={cn('animate-pulse rounded-xl bg-stone-200/70', className)} aria-hidden />;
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
    <div className="mini-rise flex flex-col items-center px-6 py-14 text-center">
      <span
        aria-hidden
        className={cn(
          'mb-5 flex h-20 w-20 items-center justify-center rounded-full ring-1 ring-inset',
          TONES[tone],
        )}
      >
        {icon}
      </span>
      <h2 className="text-lg font-semibold text-stone-900">{title}</h2>
      {text ? <p className="mt-1.5 max-w-sm text-sm text-stone-600">{text}</p> : null}
      {action ? <div className="mt-6 w-full max-w-xs">{action}</div> : null}
    </div>
  );
}

export function SectionHeading({
  title,
  subtitle,
  action,
  className,
}: Readonly<{ title: ReactNode; subtitle?: ReactNode; action?: ReactNode; className?: string }>) {
  return (
    <div className={cn('mb-3 flex items-end justify-between gap-4', className)}>
      <div className="min-w-0">
        <h2 className="truncate text-[17px] font-bold tracking-tight text-stone-900">{title}</h2>
        {subtitle ? <p className="mt-0.5 text-[13px] text-stone-500">{subtitle}</p> : null}
      </div>
      {action}
    </div>
  );
}

/** A label–value line in a summary. */
export function Row({
  label,
  value,
  strong,
  className,
}: Readonly<{ label: ReactNode; value: ReactNode; strong?: boolean; className?: string }>) {
  return (
    <div
      className={cn(
        'flex items-baseline justify-between gap-4',
        strong ? 'text-base font-bold text-stone-900' : 'text-sm',
        className,
      )}
    >
      <span className={strong ? undefined : 'text-stone-500'}>{label}</span>
      <span className="text-right tabular-nums text-stone-900">{value}</span>
    </div>
  );
}

/**
 * A panel that slides up from the bottom, for choices and confirmations on a
 * phone. `required` hides the close button (the caller keeps it open).
 */
export function MiniSheet({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  required,
}: Readonly<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  required?: boolean;
}>) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className={cn(
          'mx-auto flex max-h-[92dvh] max-w-2xl flex-col gap-0 rounded-t-[28px] border-0 bg-white p-0',
          required && '[&>button.absolute]:hidden',
        )}
        onInteractOutside={required ? (e) => e.preventDefault() : undefined}
        onEscapeKeyDown={required ? (e) => e.preventDefault() : undefined}
      >
        <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-stone-300" aria-hidden />
        <SheetHeader className="space-y-1 px-5 pb-1 pt-3 text-left">
          <SheetTitle className="pr-8 text-lg font-bold text-stone-900">{title}</SheetTitle>
          {description ? (
            <SheetDescription className="text-sm text-stone-600">{description}</SheetDescription>
          ) : (
            <SheetDescription className="sr-only">{title}</SheetDescription>
          )}
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-3">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-stone-100 bg-white px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
            {footer}
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

/** A green check that draws itself: an order or loan went through. */
export function SuccessMark({ className }: Readonly<{ className?: string }>) {
  return (
    <span
      className={cn(
        'mini-pop flex h-16 w-16 items-center justify-center rounded-full bg-emerald-600 shadow-lg shadow-emerald-600/25',
        className,
      )}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="mini-check h-8 w-8" fill="none">
        <path
          d="M5 12.5l4.5 4.5L19 7.5"
          stroke="white"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Where the customer is in a short flow: "Item · Loan plan · Confirm". */
export function Steps({ steps, current }: Readonly<{ steps: string[]; current: number }>) {
  const t = useTranslations('borrowerPortal.ui');
  return (
    <ol className="flex items-center gap-2" aria-label={t('steps')}>
      {steps.map((label, i) => (
        <li key={label} className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className={cn(
              'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold',
              i < current
                ? 'bg-stone-900 text-white'
                : i === current
                  ? 'bg-shop text-stone-900'
                  : 'bg-stone-200 text-stone-500',
            )}
            aria-current={i === current ? 'step' : undefined}
          >
            {i + 1}
          </span>
          <span
            className={cn(
              'truncate text-xs font-semibold',
              i === current ? 'text-stone-900' : 'text-stone-500',
            )}
          >
            {label}
          </span>
          {i < steps.length - 1 ? <span className="h-px flex-1 bg-stone-200" aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

/** Dark or white text, whichever reads on a provider's brand colour. */
export function readableOn(hex: string | null | undefined): '#1c1917' | '#ffffff' {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!match) return '#1c1917';
  const n = parseInt(match[1]!, 16);
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  const luminance =
    0.2126 * channel((n >> 16) & 255) +
    0.7152 * channel((n >> 8) & 255) +
    0.0722 * channel(n & 255);
  // Pick whichever contrasts more with the background.
  return (luminance + 0.05) / 0.05 > 1.05 / (luminance + 0.05) ? '#1c1917' : '#ffffff';
}

/** A provider colour usable as text on white: light brand colours (gold) are deepened. */
export function inkOf(hex: string | null | undefined): string {
  const match = /^#?([0-9a-f]{6})$/i.exec(hex?.trim() ?? '');
  if (!match) return '#8a5d00';
  if (readableOn(hex) === '#ffffff') return `#${match[1]}`;
  const n = parseInt(match[1]!, 16);
  const scale = (c: number) => Math.round(c * 0.55);
  const [r, g, b] = [scale((n >> 16) & 255), scale((n >> 8) & 255), scale(n & 255)];
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

/** "Oct 30" this year, "Oct 30, 2025" otherwise. */
export function shortDate(value: string | Date | null | undefined, locale = 'en'): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString(intlLocale(locale), {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }),
  });
}

/** Whole days from `from` to `to` (negative when `to` is past). */
export function daysBetween(from: Date, to: Date): number {
  const start = Date.UTC(from.getFullYear(), from.getMonth(), from.getDate());
  const end = Date.UTC(to.getFullYear(), to.getMonth(), to.getDate());
  return Math.round((end - start) / 86_400_000);
}

/** A short, readable reference for a long id, e.g. #PGYLE2. */
export function shortRef(id: string | null | undefined): string {
  return id ? `#${id.slice(-6).toUpperCase()}` : '';
}

/** The first photo of an item's imageUrl (a URL, or a JSON array of them). */
export function firstImage(imageUrl: string | null | undefined): string | null {
  return parseImages(imageUrl)[0] ?? null;
}

export function parseImages(imageUrl: string | null | undefined): string[] {
  if (!imageUrl) return [];
  const trimmed = imageUrl.trim();
  if (trimmed.startsWith('[')) {
    try {
      const list: unknown = JSON.parse(trimmed);
      if (Array.isArray(list)) return list.filter((s): s is string => typeof s === 'string' && !!s);
    } catch {
      /* not JSON: use as is */
    }
  }
  return trimmed ? [trimmed] : [];
}
