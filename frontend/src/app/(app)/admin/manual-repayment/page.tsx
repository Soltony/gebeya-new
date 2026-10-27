import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import ManualRepaymentPage from '@/features/repayments/components/manual-repayment-page';

export const metadata: Metadata = { title: 'Manual Repayment' };

export default async function Page() {
  await requireUser({ anyOf: ['manual-repayment:read', 'repayment-approvals:read'] });
  return <ManualRepaymentPage />;
}
