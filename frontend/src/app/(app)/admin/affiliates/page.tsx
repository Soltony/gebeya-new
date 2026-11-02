import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { AffiliatesClient } from '@/features/affiliates/components/admin/affiliates-client';

export const metadata: Metadata = { title: 'Affiliates' };

export default async function Page() {
  await requireUser({ permission: 'affiliates:read' });
  return <AffiliatesClient />;
}
