'use client';

import { Languages, LogOut, Gift, Package, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { cn } from '@/shared/lib/cn';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/shadcn/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/shadcn/dropdown-menu';
import { toast } from '@/shared/ui/toaster';
import { useSetLocale, useShopper, useSignOut, useStoreEarn } from '../hooks/use-storefront';
import { formatPhone } from '../lib/format';
import { PhoneVerification } from './phone-verification';

const iconButton =
  'inline-flex h-10 items-center gap-1.5 rounded-full px-2 text-sm font-medium sm:gap-2 sm:px-3 text-stone-700 transition hover:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-shop-deep';

/** English ⇄ Amharic, labelled in the language it switches to. */
export function LanguageSwitch({ className }: Readonly<{ className?: string }>) {
  const t = useTranslations('storefront.nav');
  const locale = useLocale();
  const setLocale = useSetLocale();
  const next = locale === 'am' ? 'en' : 'am';
  return (
    <button
      type="button"
      onClick={() => setLocale.mutate(next)}
      disabled={setLocale.isPending}
      className={cn(iconButton, className)}
      aria-label={t('language')}
      lang={next}
    >
      <Languages className="h-4 w-4" />
      <span className="sm:hidden">{next === 'am' ? 'አማ' : 'EN'}</span>
      <span className="hidden sm:inline">{next === 'am' ? 'አማርኛ' : 'English'}</span>
    </button>
  );
}

/** Sign in (a one-time code, in a dialog) or the signed-in shopper's menu. */
export function AccountMenu() {
  const t = useTranslations('storefront');
  const { data } = useShopper();
  const earn = useStoreEarn();
  const signOut = useSignOut();
  const [signingIn, setSigningIn] = useState(false);
  const phone = data?.phone ?? null;

  if (!phone) {
    return (
      <>
        <button type="button" className={iconButton} onClick={() => setSigningIn(true)}>
          <UserRound className="h-5 w-5" />
          <span className="hidden sm:inline">{t('nav.signIn')}</span>
        </button>
        <Dialog open={signingIn} onOpenChange={setSigningIn}>
          <DialogContent className="max-w-md rounded-3xl p-6 sm:p-8">
            <DialogHeader className="items-center text-center sm:text-center">
              <span className="mb-2 flex h-14 w-14 items-center justify-center rounded-full bg-shop-soft text-shop-deep">
                <UserRound className="h-7 w-7" />
              </span>
              <DialogTitle className="text-xl">{t('auth.title')}</DialogTitle>
              <DialogDescription>{t('auth.subtitle')}</DialogDescription>
            </DialogHeader>
            <PhoneVerification
              className="mt-2"
              autoFocus
              onVerified={(verified) => {
                setSigningIn(false);
                toast.success(t('auth.welcome', { phone: formatPhone(verified) }));
              }}
            />
          </DialogContent>
        </Dialog>
      </>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={iconButton} aria-label={t('nav.account')}>
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-secondary text-xs font-bold text-secondary-foreground">
          {phone.slice(-2)}
        </span>
        <span className="hidden tabular-nums lg:inline">{formatPhone(phone)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60 rounded-2xl p-1.5">
        <DropdownMenuLabel className="font-normal">
          <span className="block text-xs text-stone-500">{t('nav.account')}</span>
          <span className="block font-semibold tabular-nums text-stone-900">
            {formatPhone(phone)}
          </span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild className="rounded-xl">
          <Link href="/store/orders">
            <Package className="mr-2 h-4 w-4" />
            {t('nav.myOrders')}
          </Link>
        </DropdownMenuItem>
        {earn.visible ? (
          <DropdownMenuItem asChild className="rounded-xl">
            <Link href="/store/earn">
              <Gift className="mr-2 h-4 w-4" />
              {t('nav.earn')}
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          className="rounded-xl text-red-700 focus:text-red-700"
          onSelect={() =>
            signOut.mutate(undefined, { onSettled: () => toast(t('auth.signedOut')) })
          }
        >
          <LogOut className="mr-2 h-4 w-4" />
          {t('nav.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
