import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import LocationsPage from '@/features/organization/components/branch-locations-page';

export const metadata: Metadata = { title: 'Branch Locations' };

export default async function Page() {
  await requireUser({ permission: 'branch:read' });
  return <LocationsPage />;
}
