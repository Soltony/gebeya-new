import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { DashboardClient } from '@/features/reports/components/dashboard-client';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('dashboard') };
}

type DashboardData = Parameters<typeof DashboardClient>[0]['dashboardData'];

/** gebeya/src/app/admin/dashboard/page.tsx */
export default async function AdminDashboard() {
  await requireUser({ permission: 'dashboard:read' });
  const data = await staffPageData<DashboardData>('/admin/dashboard');
  if (!data) {
    const tp = await getTranslations('gebeya.pages');
    return <div>{tp('loadingDashboard')}</div>;
  }
  return <DashboardClient dashboardData={data} />;
}
