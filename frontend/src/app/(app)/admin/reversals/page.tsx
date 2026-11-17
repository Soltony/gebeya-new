import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import ReversalsPage from '@/features/reversals/components/reversals-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('reversals') };
}

export default async function Page() {
  await requireUser({ permission: 'reversals:read' });
  return <ReversalsPage />;
}
