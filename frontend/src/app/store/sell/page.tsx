import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { SellPage } from '@/features/merchant-onboarding/components/store/sell-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('merchantOnboarding.meta');
  return { title: t('title'), description: t('description') };
}

/** Merchant self-registration: why sell on Gebeya, the requirements and the application. */
export default function StoreSellPage() {
  return <SellPage />;
}
