'use client';

import { useTranslations } from 'next-intl';
import { ChevronDown, FlaskConical, Info, Loader2, Send } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Alert, AlertDescription, AlertTitle } from '@/shared/shadcn/alert';
import { Button } from '@/shared/shadcn/button';
import { Card } from '@/shared/shadcn/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/shadcn/collapsible';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useOverview, type PaymentFilters, type Period } from '../hooks/use-payouts';
import { errorMessage } from '../lib/format';
import { OverviewTab } from './overview-tab';
import { PaymentsTab } from './payments-tab';
import { PayoutSheet } from './payout-sheet';
import { PayoutsTab, type PayoutsView } from './payouts-tab';
import { PrepareDialog } from './prepare-dialog';

type Tab = 'overview' | 'payments' | 'payouts';

/** The steps, named under merchantPayouts.how: the ones staff take, and what a merchant should know. */
const STAFF_STEPS = [
  'collect',
  'due',
  'prepare',
  'approve',
  'transfer',
  'void',
  'refund',
  'others',
] as const;
const MERCHANT_STEPS = ['collectOwn', 'dueOwn', 'paidOut', 'refundOwn', 'othersOwn'] as const;

/** The process, as the people running it, or paid by it, should know it. */
function HowItWorks({ merchantUser }: Readonly<{ merchantUser: boolean }>) {
  const t = useTranslations('merchantPayouts.how');
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          {t(merchantUser ? 'titleOwn' : 'title')}
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="list-decimal space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            {(merchantUser ? MERCHANT_STEPS : STAFF_STEPS).map((step) => (
              <li key={step}>
                {t.rich(step, {
                  b: (text: ReactNode) => <strong className="text-foreground">{text}</strong>,
                })}
              </li>
            ))}
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

/** Marketplace › Merchant payouts: what NIB owes merchants for YagoutPay payments, and what it paid. */
export function PayoutsPage() {
  const t = useTranslations('merchantPayouts');
  const [tab, setTab] = useState<Tab>('overview');
  const [period, setPeriod] = useState<Period>({});
  const [filters, setFilters] = useState<PaymentFilters>({ view: 'ALL' });
  const [payoutsView, setPayoutsView] = useState<PayoutsView>('PENDING_APPROVAL');
  const [openId, setOpenId] = useState<string | null>(null);
  const [prepare, setPrepare] = useState<{ merchantId?: string } | null>(null);
  const overview = useOverview(period);

  if (overview.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-16">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }
  if (!overview.data) {
    return (
      <div className="flex-1 space-y-3 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{t('page.title')}</h2>
        <p className="text-destructive">
          {errorMessage(overview.error, t('common.pleaseTryAgain'))}
        </p>
        <Button variant="outline" onClick={() => overview.refetch()}>
          {t('page.tryAgain')}
        </Button>
      </div>
    );
  }

  const { data } = overview;
  const { merchantUser, prepare: mayPrepare } = data.access;
  const inProgress =
    (data.payouts.PENDING_APPROVAL?.count ?? 0) + (data.payouts.APPROVED?.count ?? 0);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-3xl font-bold tracking-tight">{t('page.title')}</h2>
          <p className="max-w-3xl text-muted-foreground">
            {t(merchantUser ? 'page.introOwn' : 'page.intro')}
          </p>
        </div>
        {mayPrepare ? (
          <Button onClick={() => setPrepare({})}>
            <Send className="mr-1 h-4 w-4" /> {t('prepare.title')}
          </Button>
        ) : null}
      </div>

      {data.sandbox ? (
        <Alert className="border-amber-400 bg-amber-50 text-amber-950 [&>svg]:text-amber-700">
          <FlaskConical className="h-4 w-4" />
          <AlertTitle>{t('page.testTitle')}</AlertTitle>
          <AlertDescription>
            {t(merchantUser ? 'page.testTextOwn' : 'page.testText')}
          </AlertDescription>
        </Alert>
      ) : null}

      <HowItWorks merchantUser={merchantUser} />

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="h-auto flex-wrap">
          <TabsTrigger value="overview">{t('page.overview')}</TabsTrigger>
          <TabsTrigger value="payments">{t('page.payments')}</TabsTrigger>
          <TabsTrigger value="payouts" className="gap-1.5">
            {t('page.payouts')}
            {inProgress > 0 ? (
              <span className="rounded-full bg-primary/15 px-1.5 text-xs tabular-nums">
                {inProgress}
              </span>
            ) : null}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="mt-4">
          <OverviewTab
            data={data}
            loading={overview.isFetching}
            period={period}
            onPeriod={setPeriod}
            onShowPayments={(next) => {
              setFilters({ ...period, ...next });
              setTab('payments');
            }}
            onShowPayouts={(status) => {
              setPayoutsView(status);
              setTab('payouts');
            }}
            onPrepare={(merchantId) => setPrepare({ merchantId })}
          />
        </TabsContent>
        <TabsContent value="payments" className="mt-4">
          <PaymentsTab
            filters={filters}
            onFilters={setFilters}
            overview={data}
            onOpenPayout={setOpenId}
          />
        </TabsContent>
        <TabsContent value="payouts" className="mt-4">
          <PayoutsTab
            view={payoutsView}
            onView={setPayoutsView}
            sandbox={data.sandbox}
            onOpen={setOpenId}
          />
        </TabsContent>
      </Tabs>

      <PayoutSheet id={openId} merchantUser={merchantUser} onClose={() => setOpenId(null)} />
      {mayPrepare ? (
        <PrepareDialog
          open={!!prepare}
          merchantId={prepare?.merchantId}
          onOpenChange={(open) => !open && setPrepare(null)}
        />
      ) : null}
    </div>
  );
}
