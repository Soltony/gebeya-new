import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import BranchPage from '@/features/marketplace/components/branch-page';

export const metadata: Metadata = { title: 'Branch' };

export default async function Page() {
  await requireUser({ permission: 'branch:read' });
  return <BranchPage />;
}
