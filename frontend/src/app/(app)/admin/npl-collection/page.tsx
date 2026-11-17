import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import NplCollectionPage from '@/features/cbs-npl/components/npl-collection-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('nplCollection') };
}

export default async function Page() {
  await requireUser({ anyOf: ['npl-collection:read', 'npl:read'] });
  return <NplCollectionPage />;
}
