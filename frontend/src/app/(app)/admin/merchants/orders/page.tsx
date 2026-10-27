import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import MerchantOrdersPage from '@/features/marketplace/components/orders-page';

export const metadata: Metadata = { title: 'Orders' };

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <MerchantOrdersPage />;
}
