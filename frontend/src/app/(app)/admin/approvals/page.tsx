import type { Metadata } from 'next';
import { ApprovalsClient } from '@/features/change-requests/components/approvals-client';
import type { PendingChangeWithDetails } from '@/features/change-requests/types/approvals';
import { reviveDates, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export const metadata: Metadata = { title: 'Approvals' };

/** gebeya/src/app/admin/approvals/page.tsx: pending provider, product, tax, scoring and settings changes. */
export default async function ApprovalsPage() {
  const [user, pendingChanges] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageData<PendingChangeWithDetails[]>('/change-requests/general'),
  ]);
  return <ApprovalsClient pendingChanges={reviveDates(pendingChanges)} currentUser={user} />;
}
