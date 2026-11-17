import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import ApplicationsPage from '@/features/loans/components/applications-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('loanApplications') };
}

export default async function Page() {
  await requireUser({ permission: 'approvals:read' });
  return <ApplicationsPage />;
}
