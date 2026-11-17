import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { ApprovalsPage } from '@/features/approvals/components/approvals-page';
import { requireFeature } from '@/infrastructure/config/feature-flags';
import { requireUser } from '@/features/auth/api/session';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('approvals') };
}

/** Maker–checker workspace: every signed-in user sees their own requests; checkers see their inbox. */
export default async function Page() {
  requireFeature('approvals');
  await requireUser();
  return <ApprovalsPage />;
}
