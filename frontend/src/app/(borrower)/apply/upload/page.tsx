import { Loader2 } from 'lucide-react';
import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { UploadClient } from '@/features/borrower-portal/components/apply-upload-client';
import { first, type SearchParams } from '@/features/gebeya-core/api/borrower-pages';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';

type Application = Parameters<typeof UploadClient>[0]['application'];

/** gebeya/src/app/apply/upload/page.tsx (only the borrower's own application). */
export default async function UploadDocumentsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const applicationId = first((await searchParams).applicationId);
  if (!applicationId) notFound();

  const application = reviveDates(
    await borrowerPageData<Application>(
      `/borrower/applications/${encodeURIComponent(applicationId)}`,
    ),
  );

  const t = await getTranslations('borrowerPortal.pages');
  return (
    <Suspense
      fallback={
        <div className="flex flex-col min-h-screen bg-background items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
            <h2 className="text-xl font-semibold">{t('loadingApplication')}</h2>
            <p className="text-muted-foreground">{t('preparingChecklist')}</p>
          </div>
        </div>
      }
    >
      <UploadClient application={application} />
    </Suspense>
  );
}
