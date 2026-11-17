import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ReversalApprovalsClient } from '@/features/change-requests/components/reversal-approvals-client';
import type { PendingReversalApproval } from '@/features/change-requests/types/reversal-approvals';
import { reviveDates, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('reversalApproval') };
}

/** gebeya/src/app/admin/reversal-approvals/page.tsx */
export default async function ReversalApprovalsPage() {
  const [user, pendingChanges] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageData<PendingReversalApproval[]>('/change-requests/reversals'),
  ]);
  return (
    <ReversalApprovalsClient pendingChanges={reviveDates(pendingChanges)} currentUser={user} />
  );
}
