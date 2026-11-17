import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import MerchantsPage from '@/features/marketplace/components/items-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('items') };
}

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <MerchantsPage />;
}
