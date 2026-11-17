'use client';

import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Loader2, Search, X } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/shadcn/card';
import { Input } from '@/shared/shadcn/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/shadcn/tabs';
import { useAuth } from '@/shared/gebeya/hooks/use-auth';
import type { LoanProvider } from '@/shared/gebeya/lib/types';
import { useReportFilters } from '../hooks/use-report-filters';
import { reportKeys, useProviderSummaries } from '../hooks/use-reports';
import {
  REPORT_TABS,
  SEARCH_PLACEHOLDERS,
  TIMEFRAMES,
  periodParams,
  rangeLabel,
  type ReportFilters,
  type ReportTab,
} from '../lib/report-filters';
import type { Translate } from '@/shared/i18n/translate';
import { ReportSummary } from './report-summary';
import { ReportToolbar } from './report-toolbar';
import { AgingTab } from './tabs/aging-tab';
import { BorrowerPerformanceTab } from './tabs/borrower-performance-tab';
import { CollectionsTab } from './tabs/collections-tab';
import { DirectPaymentsTab } from './tabs/direct-payments-tab';
import { DisbursementsTab } from './tabs/disbursements-tab';
import { FundUtilizationTab } from './tabs/fund-utilization-tab';
import { NationalBankTab } from './tabs/national-bank-tab';
import { ProviderLoansTab } from './tabs/provider-loans-tab';
import { RepaymentsTab } from './tabs/repayments-tab';
import { SubscriptionTab } from './tabs/subscription-tab';

/** The search box: typed text reaches the filters 300 ms after the last keystroke. */
function ReportSearch({
  value,
  onChange,
  placeholder,
  disabled,
}: {
  value: string;
  onChange: (search: string) => void;
  placeholder: string;
  disabled: boolean;
}) {
  const tr = useTranslations('reports.reportsClient');
  const [text, setText] = useState(value);
  // The last value handed to the filters: a different `value` comes from elsewhere (a link).
  const sent = useRef(value);
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  useEffect(() => {
    const next = text.trim();
    if (next === sent.current) return;
    const timer = setTimeout(() => {
      sent.current = next;
      onChange(next);
    }, 300);
    return () => clearTimeout(timer);
  }, [text, onChange]);

  return (
    <div className="relative w-full max-w-md">
      <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="text"
        aria-label={tr('searchReports')}
        placeholder={placeholder}
        value={disabled ? '' : text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        className="pl-9 pr-9"
      />
      {text && !disabled ? (
        <button
          type="button"
          aria-label={tr('clearSearch')}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm p-1 text-muted-foreground hover:text-foreground"
          onClick={() => {
            setText('');
            sent.current = '';
            onChange('');
          }}
        >
          <X className="h-4 w-4" />
        </button>
      ) : null}
    </div>
  );
}

function periodLabel(filters: ReportFilters, tf: Translate): string {
  if (filters.timeframe === 'custom' && filters.from) return rangeLabel(filters.from, filters.to);
  if (filters.timeframe === 'overall') return tf('allTime');
  return TIMEFRAMES.some((t) => t.value === filters.timeframe)
    ? tf(`timeframe.${filters.timeframe}`)
    : '';
}

/** gebeya/src/components/admin/reports-client.tsx, rebuilt: each tab loads its own page of data. */
export function ReportsClient({ providers }: { providers: LoanProvider[] }) {
  const tr = useTranslations('reports.reportsClient');
  const tf = useTranslations('reports.filters');
  const { currentUser, isLoading: isAuthLoading } = useAuth();
  const queryClient = useQueryClient();

  const isSuperAdminOrRecon =
    currentUser?.role === 'Super Admin' || currentUser?.role === 'Reconciliation';
  // Users with a loanProviderId are bound to that provider and only see its reports.
  const canViewAllProviders =
    isSuperAdminOrRecon ||
    (!!currentUser?.permissions?.['reports']?.read &&
      providers.length > 1 &&
      !currentUser?.loanProviderId);
  const defaultProvider = canViewAllProviders
    ? 'all'
    : (currentUser?.loanProviderId ?? providers[0]?.id ?? 'none');
  const isAllowedProvider = (providerId: string) =>
    canViewAllProviders
      ? providerId === 'all' || providers.some((p) => p.id === providerId)
      : providerId === defaultProvider;

  const { filters, update } = useReportFilters(defaultProvider, isAllowedProvider);
  const onSearch = useCallback((search: string) => update({ search }), [update]);

  const providersInView = useMemo(
    () =>
      filters.providerId === 'all'
        ? providers
        : providers.filter((p) => p.id === filters.providerId),
    [providers, filters.providerId],
  );
  const period = periodParams(filters);
  const summaries = useProviderSummaries(
    providersInView.map((p) => p.id),
    period,
  );
  const summaryTab = {
    providers: providersInView,
    summaries: summaries.summaries,
    isLoading: summaries.isLoading,
    isFetching: summaries.isFetching,
    error: summaries.error,
    onRetry: () =>
      void queryClient.invalidateQueries({ queryKey: [...reportKeys.all, 'provider-summary'] }),
  };

  if (isAuthLoading) {
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{tr('reports')}</h2>
        <div className="flex h-64 items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      </div>
    );
  }

  if (defaultProvider === 'none') {
    return (
      <div className="flex-1 space-y-4 p-8 pt-6">
        <h2 className="text-3xl font-bold tracking-tight">{tr('reports')}</h2>
        <Card className="mt-4">
          <CardHeader>
            <CardTitle>{tr('accessRestricted')}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{tr('youAreNotCurrently')}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  const tabProps = { filters, update };
  const searchKey = SEARCH_PLACEHOLDERS[filters.tab];
  const searchPlaceholder = searchKey ? tf(`search.${searchKey}`) : undefined;

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex flex-col items-start justify-between gap-2 xl:flex-row xl:items-center">
        <h2 className="text-3xl font-bold tracking-tight">{tr('reports')}</h2>
        <ReportToolbar
          filters={filters}
          update={update}
          providers={providers}
          canViewAllProviders={canViewAllProviders}
        />
      </div>

      <ReportSummary
        summaries={summaries.summaries}
        isLoading={summaries.isLoading}
        error={summaries.error}
        periodLabel={periodLabel(filters, tf)}
      />

      <ReportSearch
        value={filters.search}
        onChange={onSearch}
        placeholder={searchPlaceholder ?? tr('searchIsNotAvailable')}
        disabled={!searchPlaceholder}
      />

      <Tabs
        value={filters.tab}
        // Paging, order and status belong to the tab they were set on.
        onValueChange={(tab) =>
          update({ tab: tab as ReportTab, sort: undefined, status: undefined })
        }
        className="space-y-4"
      >
        <TabsList className="h-auto w-full justify-start overflow-x-auto">
          {REPORT_TABS.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id}>
              {tf(`tab.${tab.id}`)}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="loans">
          <ProviderLoansTab {...tabProps} />
        </TabsContent>
        <TabsContent value="disbursements">
          <DisbursementsTab {...tabProps} />
        </TabsContent>
        <TabsContent value="repayments">
          <RepaymentsTab {...tabProps} />
        </TabsContent>
        <TabsContent value="collections">
          <CollectionsTab {...tabProps} />
        </TabsContent>
        <TabsContent value="direct-payments">
          <DirectPaymentsTab {...tabProps} />
        </TabsContent>
        <TabsContent value="subscriptions">
          <SubscriptionTab />
        </TabsContent>
        <TabsContent value="utilization">
          <FundUtilizationTab {...summaryTab} />
        </TabsContent>
        <TabsContent value="aging">
          <AgingTab {...tabProps} summary={summaryTab} />
        </TabsContent>
        <TabsContent value="borrowers">
          <BorrowerPerformanceTab {...tabProps} />
        </TabsContent>
        <TabsContent value="national-bank">
          <NationalBankTab {...tabProps} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
