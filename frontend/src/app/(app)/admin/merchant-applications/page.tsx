import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { ApplicationsPage } from '@/features/merchant-onboarding/components/admin/applications-page';

export const metadata: Metadata = { title: 'Merchant Applications' };

export default async function Page() {
  await requireUser({ permission: 'merchant-applications:read' });
  return <ApplicationsPage />;
}
