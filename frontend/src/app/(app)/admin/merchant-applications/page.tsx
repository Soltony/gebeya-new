import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { ApplicationsPage } from '@/features/merchant-onboarding/components/admin/applications-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('merchantApplications') };
}

export default async function Page() {
  await requireUser({ permission: 'merchant-applications:read' });
  return <ApplicationsPage />;
}
