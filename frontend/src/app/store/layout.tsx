import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { StoreShell } from '@/features/storefront/components/store-shell';
import { appConfig } from '@/infrastructure/config/app.config';
import { env } from '@/infrastructure/config/env';
import './store.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront');
  return {
    title: { default: t('meta.title'), template: `%s · ${t('brand.name')}` },
    description: t('meta.description'),
    // The shop is public, unlike the rest of the application.
    robots: { index: true, follow: true },
    openGraph: {
      type: 'website',
      siteName: t('brand.name'),
      title: t('meta.title'),
      description: t('meta.description'),
    },
  };
}

/**
 * The web shop: anyone can browse and fill a cart; the phone number is
 * verified by a one-time code at checkout (see features/storefront).
 */
export default function StoreLayout({ children }: Readonly<{ children: ReactNode }>) {
  const bot = env().TELEGRAM_BOT_USERNAME;
  return (
    <StoreShell
      telegramUrl={bot ? `https://t.me/${bot}` : null}
      privacyUrl={appConfig.app.links.privacyPolicy ?? null}
    >
      {children}
    </StoreShell>
  );
}
