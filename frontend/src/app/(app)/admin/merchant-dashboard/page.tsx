import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import MerchantDashboardPage from '@/features/marketplace/components/merchant-dashboard-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('merchantDashboard') };
}

export default async function Page() {
  await requireUser({ permission: 'merchant-dashboard:read' });
  return <MerchantDashboardPage />;
}
