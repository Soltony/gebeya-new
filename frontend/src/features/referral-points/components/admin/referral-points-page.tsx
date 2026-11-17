'use client';

import { useTranslations } from 'next-intl';
import { ChevronDown, Info } from 'lucide-react';
import { useState } from 'react';
import { usePermissions } from '@/features/auth/components/permissions-provider';
import { Card } from '@/shared/shadcn/card';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/shared/shadcn/collapsible';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { AffiliatesTab } from './affiliates-tab';
import { OverviewTab } from './overview-tab';
import { PointsTab } from './points-tab';
import { ReportsTab, type ReportFilters } from './reports-tab';
import { RulesTab } from './rules-tab';

type Tab = 'overview' | 'affiliates' | 'rules' | 'points' | 'reports';

/** The program, as the people running it should know it. */
function HowItWorks() {
  const t = useTranslations('referralPoints.referralPointsPage');
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          {t('howReferralsAndPoints')}
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="list-decimal space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            <li>{t('customersGetAReferral')}</li>
            <li>{t('aBuyerCanEnter')}</li>
            <li>
              {t('whenTheOrderIs')} <strong>{t('points')}</strong> {t('onWhatTheBuyer')}
            </li>
            <li>
              {t('thePointsStay')} <strong>{t('pending')}</strong> {t('duringTheReturnWindow')}
            </li>
            <li>{t('customersSpendPointsAs')}</li>
            <li>
              {t('earningRulesTheExchange')} <strong>{t('aSecondPersonApproves')}</strong>{' '}
              {t('themInApprovals')}
            </li>
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

/** Loans & repayments › Referrals & points: the referral program and Points & Rewards. */
export function ReferralPointsPage() {
  const t = useTranslations('referralPoints.referralPointsPage');
  const { can } = usePermissions();
  const referrals = can('affiliates:read');
  const points = can('points:read');
  const [tab, setTab] = useState<Tab>(referrals ? 'overview' : 'points');
  const [reportFilters, setReportFilters] = useState<ReportFilters>({});
  // Opening the report from elsewhere starts it afresh (first page, its own search box).
  const [reportKey, setReportKey] = useState(0);

  /** From an affiliate or a figure to the report, filtered. */
  const openReport = (filters: ReportFilters) => {
    setReportFilters(filters);
    setReportKey((k) => k + 1);
    setTab('reports');
  };

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div>
        <h2 className="text-3xl font-bold tracking-tight">{t('referralsPoints')}</h2>
        <p className="max-w-3xl text-muted-foreground">{t('affiliatesAndTheOrders')}</p>
      </div>

      <HowItWorks />

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="h-auto flex-wrap">
          {referrals ? <TabsTrigger value="overview">{t('overview')}</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="affiliates">{t('affiliates')}</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="rules">{t('earningRules')}</TabsTrigger> : null}
          {points ? <TabsTrigger value="points">{t('pointsRewards')}</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="reports">{t('reports')}</TabsTrigger> : null}
        </TabsList>
        {referrals ? (
          <>
            <TabsContent value="overview" className="mt-4">
              <OverviewTab showPoints={points} onOpenReport={openReport} />
            </TabsContent>
            <TabsContent value="affiliates" className="mt-4">
              <AffiliatesTab showPoints={points} onOpenReport={openReport} />
            </TabsContent>
            <TabsContent value="rules" className="mt-4">
              <RulesTab />
            </TabsContent>
            <TabsContent value="reports" className="mt-4">
              <ReportsTab key={reportKey} filters={reportFilters} onFilters={setReportFilters} />
            </TabsContent>
          </>
        ) : null}
        {points ? (
          <TabsContent value="points" className="mt-4">
            <PointsTab />
          </TabsContent>
        ) : null}
      </Tabs>
    </div>
  );
}
