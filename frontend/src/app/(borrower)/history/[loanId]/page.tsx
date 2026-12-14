import { Loader2 } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { Suspense } from 'react';
import { LoanDetailClient } from '@/features/borrower-portal/components/loan-history-detail-client';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';

type LoanDetails = Parameters<typeof LoanDetailClient>[0]['loanDetails'];

/** gebeya/src/app/history/[loanId]/page.tsx (another borrower's loan → 404). */
export default async function LoanDetailPage({
  params,
}: Readonly<{ params: Promise<{ loanId: string }> }>) {
  const { loanId } = await params;
  const loanDetails = reviveDates(
    await borrowerPageData<LoanDetails>(`/borrower/loans/${encodeURIComponent(loanId)}`),
  );
  const t = await getTranslations('borrowerPortal.pages');
  return (
    <Suspense
      fallback={
        <div className="flex flex-col min-h-screen bg-background items-center justify-center">
          <div className="flex flex-col items-center gap-4">
            <Loader2 className="h-12 w-12 animate-spin text-primary" />
            <h2 className="text-xl font-semibold">{t('loadingLoanDetails')}</h2>
          </div>
        </div>
      }
    >
      <LoanDetailClient loanDetails={loanDetails} />
    </Suspense>
  );
}
