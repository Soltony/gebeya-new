import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import ReversalApprovalDetailClient from '@/features/change-requests/components/reversal-approval-detail-client';
import type { PendingChangeWithDetails } from '@/features/change-requests/types/reversal-approval-detail';
import { staffPageAttempt, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('reversalApproval') };
}

/**
 * gebeya/src/app/admin/reversal-approvals/[id]/page.tsx. The backend builds the
 * entity name and resolves provider names; a change that is not a reversal
 * answers 400 with the original message.
 */
export default async function ReversalApprovalDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  const tp = await getTranslations('gebeya.pages');
  if (!id) return <div>{tp('missingApprovalId')}</div>;
  const [user, change] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageAttempt<PendingChangeWithDetails>(
      `/change-requests/reversals/${encodeURIComponent(id)}`,
    ),
  ]);
  if (!change.ok) {
    return <div>{change.status === 404 ? tp('changeNotFound') : change.message}</div>;
  }
  return <ReversalApprovalDetailClient change={change.data} currentUser={user} />;
}
