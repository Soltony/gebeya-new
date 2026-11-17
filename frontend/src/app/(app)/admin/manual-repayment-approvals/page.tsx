import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import ManualRepaymentApprovalsPage from '@/features/repayments/components/manual-repayment-approvals-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('repaymentApprovals') };
}

export default async function Page() {
  await requireUser({ permission: 'repayment-approvals:read' });
  return <ManualRepaymentApprovalsPage />;
}
