import type { Metadata } from 'next';
import { ReversalApprovalsClient } from '@/features/change-requests/components/reversal-approvals-client';
import type { PendingReversalApproval } from '@/features/change-requests/types/reversal-approvals';
import { reviveDates, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export const metadata: Metadata = { title: 'Reversal Approval' };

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
