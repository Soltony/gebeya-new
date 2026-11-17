import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/features/auth/api/session';
import BranchPage from '@/features/marketplace/components/branch-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('branch') };
}

export default async function Page() {
  await requireUser({ permission: 'branch:read' });
  return <BranchPage />;
}
