import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { loadYagoutCheckout } from '@/features/yagout-checkout/api/yagout-checkout.routes';
import { CheckoutResult } from '@/features/yagout-checkout/components/checkout-result';
import { env } from '@/infrastructure/config/env';
import { BlankLayout } from '@/shared/layouts/layouts';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.yagout');
  return { title: t('resultTitle') };
}

/**
 * Where YagoutPay's return lands when there is no order page to send the customer
 * to. Never echoes the query string: it only picks which recorded payment to show.
 */
export default async function YagoutResultPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const { ref } = await searchParams;
  const view = await loadYagoutCheckout(ref);
  const bot = env().TELEGRAM_BOT_USERNAME;
  return (
    <BlankLayout>
      <CheckoutResult view={view} telegramUrl={bot ? `https://t.me/${bot}` : null} />
    </BlankLayout>
  );
}
