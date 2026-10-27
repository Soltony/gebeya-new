import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import DataExportPage from '@/features/reports/components/data-export-page';

export const metadata: Metadata = { title: 'Data Export' };

export default async function Page() {
  await requireUser({ permission: 'reports:read' });
  return <DataExportPage />;
}
