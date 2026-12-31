import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { PayoutsPage } from '@/features/merchant-payouts/components/payouts-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('merchantPayouts') };
}

export default async function Page() {
  await requireUser({ permission: 'merchant-payouts:read' });
  return <PayoutsPage />;
}
