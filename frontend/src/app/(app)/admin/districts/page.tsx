import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { requireUser } from '@/features/auth/api/session';
import DistrictsPage from '@/features/organization/components/districts-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('districts') };
}

export default async function Page() {
  const user = await requireUser({ permission: 'branch:read' });
  // Branch-scoped users manage their branch only (original middleware rule).
  if (user.branchCode) redirect('/admin/branch');
  return <DistrictsPage />;
}
