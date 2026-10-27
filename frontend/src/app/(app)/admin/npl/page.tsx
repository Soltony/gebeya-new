import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import NplManagementPage from '@/features/borrowers/components/npl-page';

export const metadata: Metadata = { title: 'NPL' };

export default async function Page() {
  await requireUser({ permission: 'npl:read' });
  return <NplManagementPage />;
}
