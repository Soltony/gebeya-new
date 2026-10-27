import { Loader2 } from 'lucide-react';
import { Suspense } from 'react';
import { DashboardClient } from '@/features/borrower-portal/components/dashboard-client';
import { ShopBrowse } from '@/features/borrower-portal/components/shop/shop-browse';
import { ShopItemDetail } from '@/features/borrower-portal/components/shop/shop-item-detail';
import {
  first,
  sessionBorrowerId,
  type SearchParams,
} from '@/features/gebeya-core/api/borrower-pages';
import { borrowerPageData, reviveDates } from '@/features/gebeya-core/api/page-data';

type DashboardProps = Parameters<typeof DashboardClient>[0];

interface LoanPageData {
  screen: 'shop' | 'item' | 'dashboard';
  hasActiveLoan: boolean;
  providers?: DashboardProps['providers'];
  loanHistory?: DashboardProps['initialLoanHistory'];
  taxConfigs?: DashboardProps['taxConfigs'];
  asOfDate?: DashboardProps['asOfDate'];
}

const Loading = () => (
  <div className="flex flex-col min-h-screen bg-background items-center justify-center">
    <Loader2 className="h-12 w-12 animate-spin text-primary" />
  </div>
);

/**
 * gebeya/src/app/loan/page.tsx: the shop, an item, or — for a borrower with an
 * unpaid loan, or step=products — the dashboard (the backend decides, as the
 * original page did).
 */
export default async function LoanPage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const params = await searchParams;
  await sessionBorrowerId('/loan', params);

  const data = reviveDates(
    await borrowerPageData<LoanPageData>('/borrower/loan-page', {
      view: first(params.view),
      itemId: first(params.itemId),
      step: first(params.step),
    }),
  );

  if (data.screen === 'shop') {
    return (
      <Suspense fallback={<Loading />}>
        <ShopBrowse hasActiveLoan={data.hasActiveLoan} />
      </Suspense>
    );
  }
  if (data.screen === 'item') {
    return (
      <Suspense fallback={<Loading />}>
        <ShopItemDetail />
      </Suspense>
    );
  }
  return (
    <Suspense fallback={<Loading />}>
      <DashboardClient
        providers={data.providers!}
        initialLoanHistory={data.loanHistory!}
        taxConfigs={data.taxConfigs!}
        asOfDate={data.asOfDate!}
      />
    </Suspense>
  );
}
