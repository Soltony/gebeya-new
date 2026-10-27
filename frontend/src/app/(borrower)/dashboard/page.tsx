import { Loader2 } from 'lucide-react';
import { Suspense } from 'react';
import { DashboardClient } from '@/features/borrower-portal/components/dashboard-client';
import { sessionBorrowerId, type SearchParams } from '@/features/gebeya-core/api/borrower-pages';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';

type DashboardProps = Parameters<typeof DashboardClient>[0];

interface DashboardData {
  providers: DashboardProps['providers'];
  loanHistory: DashboardProps['initialLoanHistory'];
  taxConfigs: DashboardProps['taxConfigs'];
  asOfDate: DashboardProps['asOfDate'];
}

/** gebeya/src/app/dashboard/page.tsx */
export default async function DashboardPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  await sessionBorrowerId('/dashboard', await searchParams);
  // asOfDate drives every calculation (ASOF_DATE on the backend simulates other dates).
  const data = reviveDates(await borrowerPageData<DashboardData>('/borrower/dashboard'));
  return (
    <Suspense
      fallback={
        <div className="flex flex-col min-h-screen bg-background items-center justify-center">
          <Loader2 className="h-12 w-12 animate-spin text-primary" />
        </div>
      }
    >
      <DashboardClient
        providers={data.providers}
        initialLoanHistory={data.loanHistory}
        taxConfigs={data.taxConfigs}
        asOfDate={data.asOfDate}
      />
    </Suspense>
  );
}
