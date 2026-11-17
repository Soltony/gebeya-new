import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { availableDashboardIds } from '@/features/dashboards/api/dashboards.routes';
import { DashboardsHub } from '@/features/dashboards/components/dashboards-hub';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('dashboards') };
}

export default async function Page() {
  const user = await requireUser();
  return <DashboardsHub available={availableDashboardIds(user)} />;
}
