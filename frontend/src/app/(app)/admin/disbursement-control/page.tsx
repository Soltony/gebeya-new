import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { DisbursementControlClient } from '@/features/lending-config/components/disbursement-control-client';
import type { AuthenticatedUser } from '@/shared/gebeya/hooks/use-auth';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('disbursementControl') };
}

/** gebeya/src/app/admin/disbursement-control/page.tsx (Super Admin only). */
export default async function DisbursementControlPage() {
  await requireUser({ permission: 'settings:read' });
  const user = await staffPageData<AuthenticatedUser>('/access-control/me');
  if (user.role !== 'Super Admin') {
    const tp = await getTranslations('gebeya.pages');
    return <div>{tp('noAccessPage')}</div>;
  }
  const control = await staffPageData<{ enabled: boolean }>('/lending/disbursement-control');
  return <DisbursementControlClient initialEnabled={control.enabled} />;
}
