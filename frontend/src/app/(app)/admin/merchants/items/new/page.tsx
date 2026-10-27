import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import NewItemPage from '@/features/marketplace/components/item-new-page';

export const metadata: Metadata = { title: 'New Item' };

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <NewItemPage />;
}
