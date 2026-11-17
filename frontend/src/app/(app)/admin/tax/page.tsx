import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import TaxSettingsPage from '@/features/lending-config/components/tax-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('tax') };
}

export default async function Page() {
  await requireUser({ permission: 'tax:read' });
  return <TaxSettingsPage />;
}
