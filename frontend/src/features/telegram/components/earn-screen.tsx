'use client';

import { useTranslations } from 'next-intl';
import { Loader2, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  appToasts,
  EarnContent,
  type EarnNotify,
  type EarnShare,
} from '@/features/referral-points/components/earn/earn-page';
import { telegramEarnApi } from '@/features/referral-points/lib/earn-api';
import { useTelegram } from '@/features/telegram/components/telegram-provider';
import { TgTabs } from '@/features/telegram/components/tg-tabs';
import { EmptyState } from '@/features/telegram/components/ui';
import { useBackButton } from '@/features/telegram/components/use-telegram-buttons';

/**
 * The Telegram customer's points and referral code (/tg/earn): the same
 * wallet and code as in the NIB app and the web shop, for the linked phone.
 */
export function EarnScreen() {
  const t = useTranslations('telegram.earnScreen');
  const { api, me, linkPhone, webApp, haptic } = useTelegram();
  const earnApi = useMemo(() => telegramEarnApi(api), [api]);
  // The app's toasts (the NIB app's are not mounted here), with Telegram's haptic feedback.
  const notify = useMemo<EarnNotify>(
    () => (message) => {
      haptic(message.error ? 'error' : 'success');
      appToasts(message);
    },
    [haptic],
  );
  // A shared code opens Telegram's share sheet, with the link to the shop in Telegram.
  const share = useMemo<EarnShare>(
    () => ({
      channel: 'telegram',
      link: () => me?.shareLink ?? null,
      open: (text, link) => {
        if (!webApp?.openTelegramLink) return false;
        try {
          webApp.openTelegramLink(
            `https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`,
          );
          return true;
        } catch {
          return false;
        }
      },
    }),
    [me?.shareLink, webApp],
  );
  const [linking, setLinking] = useState(false);
  useBackButton(null);

  return (
    <div>
      <header className="px-4 pb-3 pt-5">
        <h1 className="text-[26px] font-bold leading-tight">{t('earn')}</h1>
        <p className="tg-hint mt-0.5 text-[13px]">{t('shareYourCodeEarn')}</p>
      </header>
      <div className="px-3 pb-4">
        {!me?.phoneLinked ? (
          <div className="tg-section">
            <EmptyState
              icon={<Phone className="h-7 w-7" />}
              title={t('linkYourPhoneNumber')}
              text={t('yourPointsAndReferral')}
              action={
                <button
                  type="button"
                  className="tg-primary-button tg-pressable flex h-12 w-full items-center justify-center rounded-xl text-[15px] font-semibold"
                  disabled={linking}
                  onClick={() => {
                    setLinking(true);
                    void linkPhone().finally(() => setLinking(false));
                  }}
                >
                  {linking ? <Loader2 className="h-5 w-5 animate-spin" /> : t('sharePhoneNumber')}
                </button>
              }
            />
          </div>
        ) : (
          // The shared Earn content uses light cards, readable in both Telegram themes.
          <EarnContent api={earnApi} share={share} notify={notify} className="text-stone-900" />
        )}
      </div>
      <TgTabs />
    </div>
  );
}
