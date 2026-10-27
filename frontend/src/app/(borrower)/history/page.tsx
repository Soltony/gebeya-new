import { Loader2 } from 'lucide-react';
import { Suspense } from 'react';
import { HistoryClient } from '@/features/borrower-portal/components/history-client';
import { sessionBorrowerId, type SearchParams } from '@/features/gebeya-core/api/borrower-pages';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';

type HistoryProps = Parameters<typeof HistoryClient>[0];

interface HistoryData {
  loanHistory: HistoryProps['initialLoanHistory'];
  providers: HistoryProps['providers'];
  taxConfigs: HistoryProps['taxConfigs'];
  asOfDate: HistoryProps['asOfDate'];
}

/** gebeya/src/app/history/page.tsx */
export default async function HistoryPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  await sessionBorrowerId('/history', await searchParams);
  const data = reviveDates(await borrowerPageData<HistoryData>('/borrower/history'));
  return (
    <Suspense
      fallback={
        <div className="flex flex-col min-h-screen bg-background items-center justify-center">
          <Loader2 className="h-12 w-12 animate-spin text-primary" />
        </div>
      }
    >
      <HistoryClient
        initialLoanHistory={data.loanHistory}
        providers={data.providers}
        taxConfigs={data.taxConfigs}
        asOfDate={data.asOfDate}
      />
    </Suspense>
  );
}
