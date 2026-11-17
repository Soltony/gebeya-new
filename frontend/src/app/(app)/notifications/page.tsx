import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { requireUser } from '@/features/auth/api/session';
import { NotificationCenter } from '@/features/notifications/components/notification-center';
import { PageSkeleton } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('notifications') };
}

export default async function Page() {
  await requireUser();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <NotificationCenter />
    </Suspense>
  );
}
