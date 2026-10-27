import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import ApplicationsPage from '@/features/loans/components/applications-page';

export const metadata: Metadata = { title: 'Loan Applications' };

export default async function Page() {
  await requireUser({ permission: 'approvals:read' });
  return <ApplicationsPage />;
}
