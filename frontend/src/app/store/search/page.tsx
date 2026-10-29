import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { BrowsePage } from '@/features/storefront/components/browse-page';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('storefront.browse');
  return { title: t('allProducts') };
}

export default function StoreSearchPage() {
  // The filters live in the URL (useSearchParams).
  return (
    <Suspense>
      <BrowsePage />
    </Suspense>
  );
}
