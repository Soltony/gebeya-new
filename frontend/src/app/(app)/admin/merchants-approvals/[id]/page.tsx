import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import MerchantApprovalDetailClient from '@/features/change-requests/components/merchant-approval-detail-client';
import type { MerchantPendingChangeWithDetails } from '@/features/change-requests/types/merchant-approval-detail';
import { staffPageAttempt } from '@/features/gebeya-core/api/page-data';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('merchantApproval') };
}

/** gebeya/src/app/admin/merchants-approvals/[id]/page.tsx */
export default async function MerchantApprovalDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = await params;
  const change = await staffPageAttempt<MerchantPendingChangeWithDetails>(
    `/change-requests/merchants/${encodeURIComponent(id)}`,
  );
  if (!change.ok) {
    const tp = await getTranslations('gebeya.pages');
    return <div className="p-8 text-center text-muted-foreground">{tp('changeNotFound')}</div>;
  }
  return <MerchantApprovalDetailClient change={change.data} />;
}
