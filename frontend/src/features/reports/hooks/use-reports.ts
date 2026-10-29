'use client';

import { keepPreviousData, useQueries, useQuery, type UseQueryResult } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type {
  Branch,
  BranchMerchantRow,
  BranchSubscriptionRow,
  BorrowerAgingRow,
  CollectionsPage,
  DirectPaymentRow,
  District,
  LoanReportRow,
  NationalBankRow,
  ProviderSummary,
  ReportPage,
  TransactionReportRow,
} from '../types';

type Query = Record<string, string>;

export const reportKeys = {
  all: ['reports'] as const,
  report: (path: string, query: Query) => ['reports', path, query] as const,
  summary: (providerId: string, period: Query) =>
    ['reports', 'provider-summary', providerId, period] as const,
};

/** Report pages can take a while on a large book; the BFF allows two minutes. */
const REPORT_TIMEOUT_MS = 120_000;

async function fetchReport<T>(path: string, query: Query, signal: AbortSignal): Promise<T> {
  return (await apiFetch<T>(path, { query, signal, timeoutMs: REPORT_TIMEOUT_MS })).data;
}

/**
 * One report request. A filter change cancels the request it replaces, the
 * rows on screen stay until the new ones arrive, and reports are not
 * re-read when the window regains focus (the Refresh button does that).
 */
function useReport<T>(path: string, query: Query, enabled = true) {
  return useQuery({
    queryKey: reportKeys.report(path, query),
    queryFn: ({ signal }) => fetchReport<T>(path, query, signal),
    enabled,
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    staleTime: 60_000,
  });
}

export const useLoansReport = (query: Query) =>
  useReport<ReportPage<LoanReportRow>>('/api/reports/loans', query);

/** Disbursements or repayments (`type` in the query). */
export const useTransactionsReport = (query: Query) =>
  useReport<ReportPage<TransactionReportRow>>('/api/reports/transactions', query);

export const useCollectionsReport = (query: Query) =>
  useReport<CollectionsPage>('/api/reports/collections', query);

export const useNationalBankReport = (query: Query) =>
  useReport<ReportPage<NationalBankRow>>('/api/reports/national-bank', query);

export const useDirectPaymentsReport = (query: Query) =>
  useReport<ReportPage<DirectPaymentRow>>('/api/reports/direct-payments', query);

export const useAgingBorrowers = (query: Query) =>
  useReport<ReportPage<BorrowerAgingRow>>('/api/reports/aging-borrowers', query);

export const useBranchSubscriptions = (query: Query) =>
  useReport<ReportPage<BranchSubscriptionRow>>('/api/reports/subscriptions', query);

export const useBranchMerchants = (query: Query, enabled: boolean) =>
  useReport<ReportPage<BranchMerchantRow>>('/api/reports/subscriptions', query, enabled);

export function useDistricts() {
  return useQuery({
    queryKey: ['reports', 'districts'],
    queryFn: async ({ signal }) => (await apiFetch<District[]>('/api/districts', { signal })).data,
    staleTime: 5 * 60_000,
  });
}

export function useBranches() {
  return useQuery({
    queryKey: ['reports', 'branches'],
    queryFn: async ({ signal }) =>
      (await apiFetch<Branch[]>('/api/districts/branches', { signal })).data,
    staleTime: 5 * 60_000,
  });
}

function combineSummaries(results: Array<UseQueryResult<ProviderSummary>>) {
  return {
    summaries: results.flatMap((r) => (r.data ? [r.data] : [])),
    isLoading: results.some((r) => r.isLoading),
    isFetching: results.some((r) => r.isFetching),
    error: results.find((r) => r.error)?.error ?? null,
  };
}

/**
 * The summary of each provider for the period (one request per provider, in
 * parallel). `summaries` holds the ones loaded so far.
 */
export function useProviderSummaries(providerIds: string[], period: Query) {
  return useQueries({
    queries: providerIds.map((providerId) => ({
      queryKey: reportKeys.summary(providerId, period),
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        fetchReport<ProviderSummary>(
          '/api/reports/provider-summary',
          { providerId, ...period },
          signal,
        ),
      placeholderData: keepPreviousData,
      refetchOnWindowFocus: false,
      staleTime: 60_000,
    })),
    combine: combineSummaries,
  });
}
