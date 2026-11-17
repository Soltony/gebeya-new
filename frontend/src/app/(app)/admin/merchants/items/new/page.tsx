import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import NewItemPage from '@/features/marketplace/components/item-new-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('newItem') };
}

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <NewItemPage />;
}
