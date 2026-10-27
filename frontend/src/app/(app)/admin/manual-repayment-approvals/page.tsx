import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import ManualRepaymentApprovalsPage from '@/features/repayments/components/manual-repayment-approvals-page';

export const metadata: Metadata = { title: 'Repayment Approvals' };

export default async function Page() {
  await requireUser({ permission: 'repayment-approvals:read' });
  return <ManualRepaymentApprovalsPage />;
}
