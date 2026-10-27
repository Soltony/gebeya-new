import type { Metadata } from 'next';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { DisbursementControlClient } from '@/features/lending-config/components/disbursement-control-client';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export const metadata: Metadata = { title: 'Disbursement Control' };

/** gebeya/src/app/admin/disbursement-control/page.tsx (Super Admin only). */
export default async function DisbursementControlPage() {
  await requireUser({ permission: 'settings:read' });
  const user = await staffPageData<AuthenticatedUser>('/access-control/me');
  if (user.role !== 'Super Admin') {
    return <div>Forbidden</div>;
  }
  const control = await staffPageData<{ enabled: boolean }>('/lending/disbursement-control');
  return <DisbursementControlClient initialEnabled={control.enabled} />;
}
