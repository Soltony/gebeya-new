import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { ReferralPointsPage } from '@/features/referral-points/components/admin/referral-points-page';

export const metadata: Metadata = { title: 'Referrals & points' };

export default async function Page() {
  await requireUser({ anyOf: ['affiliates:read', 'points:read'] });
  return <ReferralPointsPage />;
}
