import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import { staffPageData } from '@/features/gebeya-core/api/page-data';
import { SmsManagementClient } from '@/features/sms/components/sms-management-client';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('smsManagement') };
}

type Providers = Parameters<typeof SmsManagementClient>[0]['providers'];

/** gebeya/src/app/admin/sms-management/page.tsx */
export default async function SmsManagementPage() {
  await requireUser({ permission: 'sms-management:read' });
  const providers = await staffPageData<Providers>('/sms/providers');
  return <SmsManagementClient providers={providers} />;
}
