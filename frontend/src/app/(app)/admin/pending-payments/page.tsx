import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import PendingPaymentsPage from '@/features/repayments/components/pending-payments-page';

export const metadata: Metadata = { title: 'Pending Payments' };

export default async function Page() {
  await requireUser({ anyOf: ['pending-payments:read', 'reversals:read'] });
  return <PendingPaymentsPage />;
}
