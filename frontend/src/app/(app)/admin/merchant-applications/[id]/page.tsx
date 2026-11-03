import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { ApplicationDetailPage } from '@/features/merchant-onboarding/components/admin/application-detail-page';

export const metadata: Metadata = { title: 'Merchant Application' };

export default async function Page({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  await requireUser({ permission: 'merchant-applications:read' });
  const { id } = await params;
  return <ApplicationDetailPage id={id} />;
}
