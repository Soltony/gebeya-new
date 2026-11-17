import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { PendingPaymentApprovalsClient } from '@/features/change-requests/components/payment-approvals-client';
import type { PaginatedPendingPaymentApprovals } from '@/features/change-requests/types/payment-approvals';
import { reviveDates, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('paymentApprovals') };
}

/** gebeya/src/app/admin/pending-payment-approvals/page.tsx */
export default async function PendingPaymentApprovalsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<{ page?: string }> }>) {
  const resolvedSearchParams = await searchParams;
  const page = Math.max(1, parseInt(resolvedSearchParams?.page || '1', 10) || 1);
  const [user, paginatedData] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageData<PaginatedPendingPaymentApprovals>('/change-requests/payments', { page }),
  ]);
  return (
    <PendingPaymentApprovalsClient paginatedData={reviveDates(paginatedData)} currentUser={user} />
  );
}
