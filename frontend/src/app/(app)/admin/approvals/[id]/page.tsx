import type { Metadata } from 'next';
import ApprovalsDetailClient from '@/features/change-requests/components/approval-detail-client';
import type { PendingChangeWithDetails } from '@/features/change-requests/types/approval-detail';
import { staffPageAttempt, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export const metadata: Metadata = { title: 'Approval' };

/**
 * gebeya/src/app/admin/approvals/[id]/page.tsx. The backend sanitises the
 * payload and resolves the entity and provider names; dates stay ISO strings,
 * as the original page passed them.
 */
export default async function ApprovalDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  if (!id) return <div>Missing approval id</div>;
  const [user, change] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageAttempt<PendingChangeWithDetails>(
      `/change-requests/general/${encodeURIComponent(id)}`,
    ),
  ]);
  if (!change.ok) return <div>Change not found</div>;
  return <ApprovalsDetailClient change={change.data} currentUser={user} />;
}
