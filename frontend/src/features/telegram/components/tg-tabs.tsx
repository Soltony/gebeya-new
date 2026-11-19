'use client';

/* Moved from gebeya/src/components/telegram/tg-tabs.tsx; imports adapted to AppCore. */
import { useTranslations } from 'next-intl';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Gift, Package, Store } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useTelegram } from '@/features/telegram/components/telegram-provider';

const TABS = [
  { href: '/tg', label: 'shop', icon: Store },
  { href: '/tg/orders', label: 'myOrders', icon: Package },
  { href: '/tg/earn', label: 'earn', icon: Gift },
] as const;

/**
 * Top-level navigation between the shop and the customer's orders: a tab bar
 * at the bottom, within thumb reach (sub-screens use Telegram's back button
 * and its bottom button instead).
 */
export function TgTabs() {
  const t = useTranslations('telegram.tgTabs');
  const pathname = usePathname();
  const { tap } = useTelegram();
  return (
    <>
      <div className="h-16" aria-hidden />
      <nav aria-label={t('main')} className="tg-tabbar fixed inset-x-0 bottom-0 z-30">
        <ul className="mx-auto grid max-w-lg grid-cols-3">
          {TABS.map(({ href, label, icon: Icon }) => {
            const active = href === '/tg' ? pathname === '/tg' : pathname.startsWith(href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    if (!active) tap();
                  }}
                  className={cn(
                    'flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-semibold',
                    !active && 'tg-hint',
                  )}
                >
                  <span
                    className={cn(
                      'flex h-8 w-14 items-center justify-center rounded-full transition-colors',
                      active && 'tg-primary-button',
                    )}
                  >
                    <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.8} />
                  </span>
                  {t(label)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </>
  );
}
