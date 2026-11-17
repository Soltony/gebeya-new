import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import LocationsPage from '@/features/organization/components/branch-locations-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('branchLocations') };
}

export default async function Page() {
  await requireUser({ permission: 'branch:read' });
  return <LocationsPage />;
}
