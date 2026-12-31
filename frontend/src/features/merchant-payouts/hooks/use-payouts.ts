'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  periodQuery,
  searchParams,
  type Period,
} from '@/features/discount-settlements/hooks/use-settlements';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import { downloadFromApi } from '@/infrastructure/api/download';
import type {
  ApproveResult,
  DueList,
  Overview,
  PaymentsPage,
  PaymentView,
  PayoutDetail,
  PayoutList,
  PayoutStatus,
  PrepareResult,
  TransferRequest,
} from '../types';

export type { Period };

const BASE = '/api/merchant-payouts';
const byId = (id: string, action = '') => `${BASE}/${encodeURIComponent(id)}${action}`;

/** Staff hooks: component → hook → /api/merchant-payouts → NestJS merchant-payouts. */
export const payoutKeys = {
  all: ['merchant-payouts'] as const,
  overview: (period: Period) => ['merchant-payouts', 'overview', period] as const,
  payments: (query: PaymentsQuery) => ['merchant-payouts', 'payments', query] as const,
  due: (cutoffDate: string) => ['merchant-payouts', 'due', cutoffDate] as const,
  list: (query: PayoutsQuery) => ['merchant-payouts', 'list', query] as const,
  detail: (id: string) => ['merchant-payouts', 'detail', id] as const,
};

/** Payments made in the period, by where their money stands. */
export interface PaymentFilters extends Period {
  view: PaymentView;
  search?: string;
}

export interface PayoutFilters {
  status?: PayoutStatus;
  search?: string;
}

interface Paging {
  page: number;
  pageSize: number;
}
type PaymentsQuery = PaymentFilters & Paging;
type PayoutsQuery = PayoutFilters & Paging;

const paymentsQuery = (filters: PaymentFilters) => ({
  ...periodQuery(filters),
  view: filters.view,
  search: filters.search || undefined,
});

const payoutsQuery = (filters: PayoutFilters) => ({
  status: filters.status,
  search: filters.search || undefined,
});

export function useOverview(period: Period) {
  return useQuery({
    queryKey: payoutKeys.overview(period),
    queryFn: async ({ signal }) =>
      (await apiFetch<Overview>(`${BASE}/overview`, { query: periodQuery(period), signal })).data,
    placeholderData: keepPreviousData,
  });
}

export function usePayments(query: PaymentsQuery) {
  return useQuery({
    queryKey: payoutKeys.payments(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<PaymentsPage>(`${BASE}/payments`, {
          query: { ...paymentsQuery(query), page: query.page, pageSize: query.pageSize },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

/** What each merchant is due for payments made up to the cut-off day. */
export function useDue(cutoffDate: string, enabled: boolean) {
  return useQuery({
    queryKey: payoutKeys.due(cutoffDate),
    queryFn: async ({ signal }) =>
      (await apiFetch<DueList>(`${BASE}/due`, { query: { cutoffDate }, signal })).data,
    enabled: enabled && !!cutoffDate,
  });
}

export function usePayouts(query: PayoutsQuery) {
  return useQuery({
    queryKey: payoutKeys.list(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<PayoutList>(BASE, {
          query: { ...payoutsQuery(query), page: query.page, pageSize: query.pageSize },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

export function usePayout(id: string | null) {
  return useQuery({
    queryKey: payoutKeys.detail(id ?? ''),
    queryFn: async ({ signal }) => (await apiFetch<PayoutDetail>(byId(id!), { signal })).data,
    enabled: !!id,
  });
}

/** Any figure on the page may change after an action: all are fetched again. */
function useAction<Input, Result>(path: string, body: (input: Input) => object) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: async (input: Input) =>
      (await apiFetch<Result>(path, { method: 'POST', body: body(input) })).data,
    onSuccess: () => queries.invalidateQueries({ queryKey: payoutKeys.all }),
  });
}

export const usePrepare = () =>
  useAction<{ cutoffDate: string; merchantIds: string[]; note?: string }, PrepareResult>(
    BASE,
    (input) => input,
  );

export const useApprove = () =>
  useAction<string[], ApproveResult>(`${BASE}/approve`, (ids) => ({ ids }));

export const useRecordTransfer = (id: string) =>
  useAction<TransferRequest, PayoutDetail>(byId(id, '/transfer'), (input) => input);

export const useVoidPayout = (id: string) =>
  useAction<string, PayoutDetail>(byId(id, '/void'), (reason) => ({ reason }));

// ── Excel downloads (the server builds and names them) ───────────────────────

export const downloadOverview = (period: Period) =>
  downloadFromApi(
    `${BASE}/overview/export`,
    searchParams(periodQuery(period)),
    'Merchant_payouts_summary.xlsx',
  );

export const downloadPayments = (filters: PaymentFilters) =>
  downloadFromApi(
    `${BASE}/payments/export`,
    searchParams(paymentsQuery(filters)),
    'YagoutPay_payments.xlsx',
  );

export const downloadPayouts = (filters: PayoutFilters) =>
  downloadFromApi(`${BASE}/export`, searchParams(payoutsQuery(filters)), 'Merchant_payouts.xlsx');

export const downloadStatement = (id: string, reference: string) =>
  downloadFromApi(byId(id, '/statement'), new URLSearchParams(), `Payout_${reference}.xlsx`);
