import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ApplyPage } from '@/features/merchant-onboarding/components/store/apply-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('merchantOnboarding.meta');
  return { title: t('applyTitle'), robots: { index: false } };
}

export default function StoreSellApplyPage() {
  return <ApplyPage />;
}
