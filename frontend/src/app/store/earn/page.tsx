import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { StoreEarnPage } from '@/features/storefront/components/earn-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.earn');
  return { title: t('title'), robots: { index: false } };
}

export default function StoreEarnRoute() {
  return <StoreEarnPage />;
}
