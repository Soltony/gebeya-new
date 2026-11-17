import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { requireUser } from '@/features/auth/api/session';
import { ReferenceDataPage } from '@/features/reference-data/components/reference-data-page';
import { PageSkeleton } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('referenceData') };
}

export default async function Page() {
  await requireUser({ permission: 'reference-data:read' });
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ReferenceDataPage />
    </Suspense>
  );
}
