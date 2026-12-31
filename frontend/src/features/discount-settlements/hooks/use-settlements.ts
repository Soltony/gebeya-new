'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import { downloadFromApi } from '@/infrastructure/api/download';
import type {
  ApproveResult,
  DueList,
  LinesPage,
  LineView,
  Overview,
  PaymentRequest,
  PrepareResult,
  SettlementDetail,
  SettlementList,
  SettlementStatus,
} from '../types';

/** Staff hooks: component → hook → /api/discount-settlements → NestJS discount-settlements. */
export const settlementKeys = {
  all: ['discount-settlements'] as const,
  overview: (period: Period) => ['discount-settlements', 'overview', period] as const,
  lines: (query: LinesQuery) => ['discount-settlements', 'lines', query] as const,
  due: (cutoffDate: string) => ['discount-settlements', 'due', cutoffDate] as const,
  list: (query: SettlementQuery) => ['discount-settlements', 'list', query] as const,
  detail: (id: string) => ['discount-settlements', 'detail', id] as const,
};

const BASE = '/api/discount-settlements';

/** Orders placed from … to (days, inclusive), optionally one merchant's. */
export interface Period {
  from?: string;
  to?: string;
  merchantId?: string;
}

export interface LinesQuery extends Period {
  view: LineView;
  discountRuleId?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export interface SettlementQuery {
  status?: SettlementStatus;
  merchantId?: string;
  search?: string;
  page: number;
  pageSize: number;
}

export const periodQuery = (period: Period) => ({
  from: period.from || undefined,
  to: period.to || undefined,
  merchantId: period.merchantId || undefined,
});

const linesQuery = (query: Omit<LinesQuery, 'page' | 'pageSize'>) => ({
  ...periodQuery(query),
  view: query.view,
  discountRuleId: query.discountRuleId || undefined,
  search: query.search || undefined,
});

const settlementQuery = (query: Omit<SettlementQuery, 'page' | 'pageSize'>) => ({
  status: query.status,
  merchantId: query.merchantId || undefined,
  search: query.search || undefined,
});

export const searchParams = (query: Record<string, string | number | undefined>) =>
  new URLSearchParams(
    Object.entries(query)
      .filter(([, value]) => value !== undefined && value !== '')
      .map(([key, value]) => [key, String(value)]),
  );

export function useOverview(period: Period) {
  return useQuery({
    queryKey: settlementKeys.overview(period),
    queryFn: async ({ signal }) =>
      (await apiFetch<Overview>(`${BASE}/overview`, { query: periodQuery(period), signal })).data,
    placeholderData: keepPreviousData,
  });
}

export function useLines(query: LinesQuery, enabled = true) {
  return useQuery({
    queryKey: settlementKeys.lines(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<LinesPage>(`${BASE}/lines`, {
          query: { ...linesQuery(query), page: query.page, pageSize: query.pageSize },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** What each merchant is due for orders placed up to the cut-off day. */
export function useDue(cutoffDate: string, enabled: boolean) {
  return useQuery({
    queryKey: settlementKeys.due(cutoffDate),
    queryFn: async ({ signal }) =>
      (await apiFetch<DueList>(`${BASE}/due`, { query: { cutoffDate }, signal })).data,
    enabled: enabled && !!cutoffDate,
  });
}

export function useSettlements(query: SettlementQuery) {
  return useQuery({
    queryKey: settlementKeys.list(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<SettlementList>(BASE, {
          query: { ...settlementQuery(query), page: query.page, pageSize: query.pageSize },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

export function useSettlement(id: string | null) {
  return useQuery({
    queryKey: settlementKeys.detail(id ?? ''),
    queryFn: async ({ signal }) =>
      (await apiFetch<SettlementDetail>(`${BASE}/${encodeURIComponent(id!)}`, { signal })).data,
    enabled: !!id,
  });
}

/** Every figure on the page may change after an action: they are all refetched. */
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: settlementKeys.all });
}

export function usePrepare() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { cutoffDate: string; merchantIds: string[]; note?: string }) =>
      (await apiFetch<PrepareResult>(BASE, { method: 'POST', body: input })).data,
    onSuccess: refresh,
  });
}

export function useApprove() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (ids: string[]) =>
      (await apiFetch<ApproveResult>(`${BASE}/approve`, { method: 'POST', body: { ids } })).data,
    onSuccess: refresh,
  });
}

export function useRecordPayment(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: PaymentRequest) =>
      (
        await apiFetch<SettlementDetail>(`${BASE}/${encodeURIComponent(id)}/payment`, {
          method: 'POST',
          body: input,
        })
      ).data,
    onSuccess: refresh,
  });
}

export function useVoidSettlement(id: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (reason: string) =>
      (
        await apiFetch<SettlementDetail>(`${BASE}/${encodeURIComponent(id)}/void`, {
          method: 'POST',
          body: { reason },
        })
      ).data,
    onSuccess: refresh,
  });
}

// ── Excel downloads (the server builds them) ─────────────────────────────────

export const downloadOverview = (period: Period) =>
  downloadFromApi(
    `${BASE}/overview/export`,
    searchParams(periodQuery(period)),
    'Bank_discounts_summary.xlsx',
  );

export const downloadLines = (query: Omit<LinesQuery, 'page' | 'pageSize'>) =>
  downloadFromApi(`${BASE}/lines/export`, searchParams(linesQuery(query)), 'Bank_discounts.xlsx');

export const downloadSettlements = (query: Omit<SettlementQuery, 'page' | 'pageSize'>) =>
  downloadFromApi(
    `${BASE}/export`,
    searchParams(settlementQuery(query)),
    'Discount_settlements.xlsx',
  );

export const downloadStatement = (id: string, reference: string) =>
  downloadFromApi(
    `${BASE}/${encodeURIComponent(id)}/statement`,
    new URLSearchParams(),
    `Settlement_${reference}.xlsx`,
  );
