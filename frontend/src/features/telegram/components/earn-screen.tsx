'use client';

import { Loader2, Phone } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EarnContent } from '@/features/referral-points/components/earn/earn-page';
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
  const { api, me, linkPhone } = useTelegram();
  const earnApi = useMemo(() => telegramEarnApi(api), [api]);
  const [linking, setLinking] = useState(false);
  useBackButton(null);

  return (
    <div>
      <header className="px-4 pb-3 pt-5">
        <h1 className="text-[26px] font-bold leading-tight">Earn</h1>
        <p className="tg-hint mt-0.5 text-[13px]">
          Share your code, earn points when friends order, and spend them when you shop.
        </p>
      </header>
      <div className="px-3 pb-4">
        {!me?.phoneLinked ? (
          <div className="tg-section">
            <EmptyState
              icon={<Phone className="h-7 w-7" />}
              title="Link your phone number"
              text="Your points and referral code are kept under your phone number. Share it once to see them here."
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
                  {linking ? <Loader2 className="h-5 w-5 animate-spin" /> : 'Share phone number'}
                </button>
              }
            />
          </div>
        ) : (
          // The shared Earn content uses light cards, readable in both Telegram themes.
          <EarnContent api={earnApi} className="text-stone-900" />
        )}
      </div>
      <TgTabs />
    </div>
  );
}
