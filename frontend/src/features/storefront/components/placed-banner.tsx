'use client';

import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { formatPhone } from '../lib/format';

const CONFETTI_COLORS = ['#fdb913', '#8b4e20', '#10b981', '#f97316', '#0ea5e9', '#e11d48'];

/** A small burst of confetti: placing an order deserves a moment. */
function Confetti() {
  return (
    <div
      className="store-confetti pointer-events-none absolute left-1/2 top-1/2 h-0 w-0"
      aria-hidden
    >
      {Array.from({ length: 22 }, (_, i) => {
        const angle = (i / 22) * Math.PI * 2;
        const distance = 90 + (i % 5) * 28;
        return (
          <span
            key={i}
            style={{
              background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              ['--x' as string]: `${Math.cos(angle) * distance}px`,
              ['--y' as string]: `${Math.sin(angle) * distance - 40}px`,
              ['--r' as string]: `${(i * 47) % 360}deg`,
              animationDelay: `${(i % 4) * 40}ms`,
            }}
          />
        );
      })}
    </div>
  );
}

/**
 * "Your order is placed!", shown once on the page checkout leads to: the order
 * itself, the orders list, or checkout again when some shops' orders failed.
 */
export function PlacedBanner({
  count,
  phone,
  className,
  children,
}: Readonly<{ count: number; phone: string; className?: string; children?: ReactNode }>) {
  const t = useTranslations('storefront.checkout');
  return (
    <div
      role="status"
      className={cn(
        'store-rise rounded-3xl bg-emerald-50 p-4 ring-1 ring-emerald-100 sm:p-5',
        className,
      )}
    >
      <div className="flex items-center gap-4">
        <span className="relative shrink-0">
          <Confetti />
          <svg viewBox="0 0 52 52" className="store-pop store-check h-12 w-12" aria-hidden>
            <circle cx="26" cy="26" r="25" fill="#10b981" />
            <path
              d="M15 27l7 7 15-16"
              fill="none"
              stroke="#fff"
              strokeWidth="4.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
        <div className="min-w-0">
          <p className="text-lg font-extrabold tracking-tight text-stone-900 sm:text-xl">
            {t('successTitle', { count })}
          </p>
          <p className="mt-0.5 text-sm leading-relaxed text-stone-600">
            {t('successText', { phone: formatPhone(phone) })}
          </p>
        </div>
      </div>
      {children}
    </div>
  );
}
