import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { DashboardClient } from '@/features/reports/components/dashboard-client';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';
import { allMenuItems } from '@/shared/gebeya/lib/menu-items';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('dashboard') };
}

type DashboardData = Parameters<typeof DashboardClient>[0]['dashboardData'];

/**
 * The staff home (gebeya/src/app/admin/page.tsx): merchants go to their
 * dashboard, users without the dashboard to the first page they may open.
 */
export default async function AdminRootPage() {
  const user = await staffPageData<AuthenticatedUser>('/access-control/me');

  const hasMerchantDashboardAccess = user.permissions['merchant-dashboard']?.read;
  if (user.merchantId && hasMerchantDashboardAccess) {
    redirect('/admin/merchant-dashboard');
  }

  const hasDashboardAccess = user.permissions['dashboard']?.read;
  // Without dashboard access, go to the first page the user DOES have access to.
  if (!hasDashboardAccess) {
    const firstAllowedPage = allMenuItems.find((item) => {
      const moduleName = item.label.toLowerCase().replace(/\s+/g, '-');
      return user.permissions && user.permissions[moduleName]?.read;
    });
    if (firstAllowedPage) redirect(firstAllowedPage.path);

    const tp = await getTranslations('gebeya.pages');
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{tp('accessDenied')}</h2>
        <p className="text-muted-foreground">{tp('noPagesAllowed')}</p>
      </div>
    );
  }

  const data = await staffPageData<DashboardData>('/admin/dashboard');
  if (!data || !data.overallData) {
    const tp = await getTranslations('gebeya.pages');
    return <div>{tp('loadingDashboard')}</div>;
  }
  return <DashboardClient dashboardData={data} />;
}
