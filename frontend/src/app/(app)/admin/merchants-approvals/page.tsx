import type { Metadata } from 'next';
import { MerchantApprovalsClient } from '@/features/change-requests/components/merchants-approvals-client';
import { staffPageData } from '@/features/gebeya-core/api/page-data';

export const metadata: Metadata = { title: 'Merchants Approvals' };

type Changes = Parameters<typeof MerchantApprovalsClient>[0]['changes'];

/** gebeya/src/app/admin/merchants-approvals/page.tsx: pending merchant, item, discount and location changes. */
export default async function MerchantApprovalsPage() {
  const changes = await staffPageData<Changes>('/change-requests/merchants');
  return <MerchantApprovalsClient changes={changes} />;
}
