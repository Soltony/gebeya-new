import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import NplManagementPage from '@/features/borrowers/components/npl-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('npl') };
}

export default async function Page() {
  await requireUser({ permission: 'npl:read' });
  return <NplManagementPage />;
}
