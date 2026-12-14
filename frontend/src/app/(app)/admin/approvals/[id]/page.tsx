import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import ApprovalsDetailClient from '@/features/change-requests/components/approval-detail-client';
import type { PendingChangeWithDetails } from '@/features/change-requests/types/approval-detail';
import { staffPageAttempt, staffPageData } from '@/features/gebeya-core/api/page-data';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('approval') };
}

/**
 * gebeya/src/app/admin/approvals/[id]/page.tsx. The backend sanitises the
 * payload and resolves the entity and provider names; dates stay ISO strings,
 * as the original page passed them.
 */
export default async function ApprovalDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  const tp = await getTranslations('gebeya.pages');
  if (!id) return <div>{tp('missingApprovalId')}</div>;
  const [user, change] = await Promise.all([
    staffPageData<AuthenticatedUser>('/access-control/me'),
    staffPageAttempt<PendingChangeWithDetails>(
      `/change-requests/general/${encodeURIComponent(id)}`,
    ),
  ]);
  if (!change.ok) return <div>{tp('changeNotFound')}</div>;
  return <ApprovalsDetailClient change={change.data} currentUser={user} />;
}
