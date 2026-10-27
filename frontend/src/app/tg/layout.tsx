import type { Metadata } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { TelegramProvider } from '@/features/telegram/components/telegram-provider';
import { env } from '@/infrastructure/config/env';
import './tg.css';

export const metadata: Metadata = {
  title: { absolute: 'Gebeya' },
  description: 'Shop from verified merchants in Telegram.',
};

/**
 * Telegram Mini App shell (gebeya/src/app/tg/layout.tsx). Reading the CSP
 * nonce also keeps these pages dynamic; every API call is authenticated by
 * Telegram's initData, not by a session.
 */
export default async function TelegramLayout({ children }: Readonly<{ children: ReactNode }>) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <TelegramProvider nonce={nonce} botUsername={env().TELEGRAM_BOT_USERNAME}>
      {children}
    </TelegramProvider>
  );
}
