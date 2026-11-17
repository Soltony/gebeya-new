import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import ManualRepaymentPage from '@/features/repayments/components/manual-repayment-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('manualRepayment') };
}

export default async function Page() {
  await requireUser({ anyOf: ['manual-repayment:read', 'repayment-approvals:read'] });
  return <ManualRepaymentPage />;
}
