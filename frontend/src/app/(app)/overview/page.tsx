import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Prefetch } from '@/features/auth/api/prefetch';
import { loadDashboard } from '@/features/dashboard/api/dashboard.routes';
import { DashboardView } from '@/features/dashboard/components/dashboard-view';
import { dashboardQueryKey } from '@/features/dashboard/types';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('dashboard') };
}

export default function DashboardPage() {
  return (
    <Prefetch queries={[{ queryKey: dashboardQueryKey, queryFn: loadDashboard }]}>
      <DashboardView />
    </Prefetch>
  );
}
