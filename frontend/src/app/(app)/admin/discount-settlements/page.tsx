import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { SettlementsPage } from '@/features/discount-settlements/components/settlements-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('discountSettlements') };
}

export default async function Page() {
  await requireUser({ permission: 'discount-settlements:read' });
  return <SettlementsPage />;
}
