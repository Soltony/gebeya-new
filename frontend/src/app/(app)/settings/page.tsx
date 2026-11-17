import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { requireUser } from '@/features/auth/api/session';
import { SettingsPage } from '@/features/settings/components/settings-page';
import { PageSkeleton } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('settings') };
}

export default async function Page() {
  await requireUser({ permission: 'settings:read' });
  return (
    <Suspense fallback={<PageSkeleton />}>
      <SettingsPage />
    </Suspense>
  );
}
