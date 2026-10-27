import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import ReversalsPage from '@/features/reversals/components/reversals-page';

export const metadata: Metadata = { title: 'Reversals' };

export default async function Page() {
  await requireUser({ permission: 'reversals:read' });
  return <ReversalsPage />;
}
