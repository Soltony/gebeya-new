'use client';

import { useTranslations } from 'next-intl';
import {
  appToasts,
  EarnContent,
  type EarnShare,
} from '@/features/referral-points/components/earn/earn-page';
import { webShopEarnApi } from '@/features/referral-points/lib/earn-api';
import { useShopper } from '../hooks/use-storefront';
import { SignInGate } from './sign-in-gate';

/** A shared code sends friends to this web shop. */
const WEB_SHARE: EarnShare = { channel: 'web', link: () => `${window.location.origin}/store` };

/**
 * The web shopper's points and referral code (/store/earn): the same wallet
 * and code as in the NIB app and on Telegram, for the verified phone number.
 */
export function StoreEarnPage() {
  const t = useTranslations('storefront.earn');
  const shopper = useShopper();

  if (shopper.isLoading) {
    return (
      <div className="mx-auto max-w-3xl animate-pulse space-y-4 px-4 pt-10 sm:px-6" aria-hidden>
        <div className="h-8 w-56 rounded-lg bg-stone-200/70" />
        <div className="h-40 rounded-3xl bg-stone-200/70" />
      </div>
    );
  }
  if (!shopper.data?.phone) return <SignInGate title={t('signInTitle')} text={t('signInText')} />;

  return (
    <div className="mx-auto max-w-3xl px-4 pb-16 pt-6 sm:px-6 sm:pt-10">
      <h1 className="text-2xl font-extrabold tracking-tight text-stone-900 sm:text-3xl">
        {t('title')}
      </h1>
      <p className="mt-1 text-sm text-stone-600">{t('subtitle')}</p>
      {/* The shop's toasts: the NIB app's are not mounted here. */}
      <EarnContent api={webShopEarnApi} share={WEB_SHARE} notify={appToasts} className="mt-6" />
    </div>
  );
}
