import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import AccessControlPage from '@/features/access-control/components/access-control-page';

export const metadata: Metadata = { title: 'Access Control' };

export default async function Page() {
  await requireUser({ permission: 'access-control:read' });
  return <AccessControlPage />;
}
