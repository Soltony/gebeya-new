import type { Metadata } from 'next';
import MerchantApprovalDetailClient from '@/features/change-requests/components/merchant-approval-detail-client';
import type { MerchantPendingChangeWithDetails } from '@/features/change-requests/types/merchant-approval-detail';
import { staffPageAttempt } from '@/features/gebeya-core/api/page-data';

export const metadata: Metadata = { title: 'Merchant Approval' };

/** gebeya/src/app/admin/merchants-approvals/[id]/page.tsx */
export default async function MerchantApprovalDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  const change = await staffPageAttempt<MerchantPendingChangeWithDetails>(
    `/change-requests/merchants/${encodeURIComponent(id)}`,
  );
  if (!change.ok) {
    return <div className="p-8 text-center text-muted-foreground">Change not found.</div>;
  }
  return <MerchantApprovalDetailClient change={change.data} />;
}
