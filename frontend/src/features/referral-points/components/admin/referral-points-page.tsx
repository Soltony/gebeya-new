'use client';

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
  return (
    <Collapsible>
      <Card>
        <CollapsibleTrigger className="flex w-full items-center gap-2 p-4 text-left text-sm font-medium">
          <Info className="h-4 w-4 text-muted-foreground" />
          How referrals and points work
          <ChevronDown className="ml-auto h-4 w-4 text-muted-foreground" />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ol className="list-decimal space-y-1.5 px-9 pb-4 text-sm text-muted-foreground">
            <li>
              Customers get a referral code on the Earn page; staff can add agents, who need a
              customer account with a linked bank account. Every affiliate follows the same rules.
            </li>
            <li>
              A buyer can enter one code on an order. The code belongs to that order only: the next
              order can use another code, or none.
            </li>
            <li>
              When the order is delivered and its money is confirmed (paid, or the loan disbursed to
              the merchant), the affiliate earns <strong>points</strong> on what the buyer paid or
              financed after every discount. No cash is paid out.
            </li>
            <li>
              The points stay <strong>pending</strong> during the return window, then become
              available in the affiliate’s wallet. A cancelled or refunded order takes them back.
            </li>
            <li>
              Customers spend points as a discount at checkout, the last step after merchant and
              bank discounts, at the exchange rate in force. The bank funds it: merchants are paid
              the points part through Discount Settlements.
            </li>
            <li>
              Earning rules, the exchange rate, the redemption policy and manual adjustments take
              effect only when <strong>a second person approves</strong> them in Approvals.
            </li>
          </ol>
        </CollapsibleContent>
      </Card>
    </Collapsible>
  );
}

/** Loans & repayments › Referrals & points: the referral program and Points & Rewards. */
export function ReferralPointsPage() {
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
        <h2 className="text-3xl font-bold tracking-tight">Referrals &amp; points</h2>
        <p className="max-w-3xl text-muted-foreground">
          Affiliates and the orders they refer, the points they earn, and the points customers spend
          at checkout. Rule, rate and policy changes and manual adjustments go through approval.
        </p>
      </div>

      <HowItWorks />

      <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
        <TabsList className="h-auto flex-wrap">
          {referrals ? <TabsTrigger value="overview">Overview</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="affiliates">Affiliates</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="rules">Earning rules</TabsTrigger> : null}
          {points ? <TabsTrigger value="points">Points &amp; rewards</TabsTrigger> : null}
          {referrals ? <TabsTrigger value="reports">Reports</TabsTrigger> : null}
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
