import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Loader2 } from 'lucide-react';
import { Suspense } from 'react';
import { EarnPage } from '@/features/referral-points/components/earn/earn-page';
import { sessionBorrowerId, type SearchParams } from '@/features/gebeya-core/api/borrower-pages';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('gebeya.titles');
  return { title: t('earn') };
}

/** The mini app's Earn page: points, the referral code and what it earned. */
export default async function Page({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  await sessionBorrowerId('/earn', await searchParams);
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center">
          <Loader2 className="h-10 w-10 animate-spin text-stone-400" />
        </div>
      }
    >
      <EarnPage />
    </Suspense>
  );
}
