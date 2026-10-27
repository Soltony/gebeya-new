import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { reviveDates, staffPageData } from '@/features/gebeya-core/api/page-data';
import { CampaignDetailClient } from '@/features/sms/components/campaign-detail-client';

export const metadata: Metadata = { title: 'SMS Campaign' };

type Campaign = Parameters<typeof CampaignDetailClient>[0]['campaign'];

/** gebeya/src/app/admin/sms-management/campaigns/[id]/page.tsx (missing → 404). */
export default async function CampaignDetailPage({
  params,
}: Readonly<{ params: Promise<{ id: string }> }>) {
  await requireUser({ permission: 'sms-management:read' });
  const { id } = await params;
  const campaign = await staffPageData<Campaign>(`/sms/campaigns/${encodeURIComponent(id)}`);
  return <CampaignDetailClient campaign={reviveDates(campaign)} />;
}
