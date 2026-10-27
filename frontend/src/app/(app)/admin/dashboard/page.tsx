import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { DashboardClient } from '@/features/reports/components/dashboard-client';

export const metadata: Metadata = { title: 'Dashboard' };

type DashboardData = Parameters<typeof DashboardClient>[0]['dashboardData'];

/** gebeya/src/app/admin/dashboard/page.tsx */
export default async function AdminDashboard() {
  await requireUser({ permission: 'dashboard:read' });
  const data = await staffPageData<DashboardData>('/admin/dashboard');
  if (!data) {
    return <div>Loading dashboard...</div>;
  }
  return <DashboardClient dashboardData={data} />;
}
