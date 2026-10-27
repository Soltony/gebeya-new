import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import MerchantDashboardPage from '@/features/marketplace/components/merchant-dashboard-page';

export const metadata: Metadata = { title: 'Merchant Dashboard' };

export default async function Page() {
  await requireUser({ permission: 'merchant-dashboard:read' });
  return <MerchantDashboardPage />;
}
