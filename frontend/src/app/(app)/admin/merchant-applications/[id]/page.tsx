import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { ApplicationDetailPage } from '@/features/merchant-onboarding/components/admin/application-detail-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('merchantApplication') };
}

export default async function Page({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  await requireUser({ permission: 'merchant-applications:read' });
  const { id } = await params;
  return <ApplicationDetailPage id={id} />;
}
