import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import MerchantsPage from '@/features/marketplace/components/items-page';

export const metadata: Metadata = { title: 'Items' };

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <MerchantsPage />;
}
