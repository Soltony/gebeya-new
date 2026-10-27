import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import MerchantLocationsPage from '@/features/marketplace/components/merchant-locations-page';

export const metadata: Metadata = { title: 'Locations' };

export default async function Page() {
  await requireUser({ permission: 'merchants:read' });
  return <MerchantLocationsPage />;
}
