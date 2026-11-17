import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { ReferralPointsPage } from '@/features/referral-points/components/admin/referral-points-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('referralsAndPoints') };
}

export default async function Page() {
  await requireUser({ anyOf: ['affiliates:read', 'points:read'] });
  return <ReferralPointsPage />;
}
