import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import DataExportPage from '@/features/reports/components/data-export-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('dataExport') };
}

export default async function Page() {
  await requireUser({ permission: 'reports:read' });
  return <DataExportPage />;
}
