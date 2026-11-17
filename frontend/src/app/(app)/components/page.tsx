import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { ComponentGalleryPage } from '@/features/component-gallery/components/component-gallery-page';
import { isFeatureEnabled } from '@/infrastructure/config/app-config.schema';
import { appConfig } from '@/infrastructure/config/app.config';
import { PageSkeleton } from '@/shared/ui/feedback';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('components') };
}

export default function Page() {
  if (!isFeatureEnabled(appConfig, 'componentGallery')) notFound();
  return (
    <Suspense fallback={<PageSkeleton />}>
      <ComponentGalleryPage />
    </Suspense>
  );
}
