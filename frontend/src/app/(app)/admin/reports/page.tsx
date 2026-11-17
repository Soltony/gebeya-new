import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { ReportsClient } from '@/features/reports/components/reports-client';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('reports') };
}

type Providers = Parameters<typeof ReportsClient>[0]['providers'];

/** gebeya/src/app/admin/reports/page.tsx (providers scoped to the user as before). */
export default async function AdminReportsPage() {
  await requireUser({ permission: 'reports:read' });
  const providers = await staffPageData<Providers>('/reports/providers');
  return <ReportsClient providers={providers} />;
}
