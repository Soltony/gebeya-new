import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import EditItemPage from '@/features/marketplace/components/item-edit-page';

export const metadata: Metadata = { title: 'Edit Item' };

export default async function Page({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  await requireUser({ permission: 'merchants:read' });
  return <EditItemPage params={params} />;
}
