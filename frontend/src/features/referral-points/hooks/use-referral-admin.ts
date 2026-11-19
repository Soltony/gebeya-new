'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import { periodQuery } from '../lib/format';
import type {
  Affiliate,
  AffiliateSource,
  AffiliateStatus,
  ConfigVersion,
  EarningsRunResult,
  EntryType,
  LedgerEntry,
  Paged,
  PointsOverview,
  PointsSettings,
  ReconciliationReport,
  ReferralOverview,
  ReferralRules,
  ReferralStatus,
  ReferredOrder,
  ReferredOrdersPage,
  RulesView,
  Wallet,
} from '../types';

/** Staff hooks: component → hook → /api/referrals, /api/points → NestJS referrals and points. */
export const referralKeys = {
  all: ['referral-points'] as const,
  overview: (period: Period) => ['referral-points', 'overview', period] as const,
  rules: ['referral-points', 'rules'] as const,
  affiliates: (query: AffiliateQuery) => ['referral-points', 'affiliates', query] as const,
  affiliate: (id: string) => ['referral-points', 'affiliate', id] as const,
  orders: (query: ReferredOrderQuery) => ['referral-points', 'orders', query] as const,
  points: ['referral-points', 'points'] as const,
  configHistory: ['referral-points', 'points', 'history'] as const,
  wallets: (query: WalletQuery) => ['referral-points', 'points', 'wallets', query] as const,
  ledger: (query: LedgerQuery) => ['referral-points', 'points', 'ledger', query] as const,
};

/** Days, both included (YYYY-MM-DD, Addis Ababa). */
export interface Period {
  from?: string;
  to?: string;
}

export interface AffiliateQuery {
  status?: AffiliateStatus;
  source?: AffiliateSource;
  search?: string;
  page: number;
  pageSize: number;
}

export interface ReferredOrderQuery extends Period {
  affiliateId?: string;
  status?: ReferralStatus;
  search?: string;
  page: number;
  pageSize: number;
}

export interface WalletQuery {
  search?: string;
  page: number;
  pageSize: number;
}

export interface LedgerQuery {
  customerId?: string;
  type?: EntryType;
  search?: string;
  page: number;
  pageSize: number;
}

/** Leaves out empty filters. */
const clean = <T extends object>(query: T) =>
  Object.fromEntries(
    Object.entries(query).filter(([, v]) => v !== undefined && v !== '' && v !== null),
  ) as Record<string, string | number>;

/** Every figure on the page may change after an action: they are all refetched. */
function useRefresh() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: referralKeys.all });
}

// ── Referral program ───────────────────────────────────────────────────────

export function useReferralOverview(period: Period) {
  return useQuery({
    queryKey: referralKeys.overview(period),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<ReferralOverview>('/api/referrals/overview', {
          query: clean(periodQuery(period)),
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

export function useRules() {
  return useQuery({
    queryKey: referralKeys.rules,
    queryFn: async ({ signal }) =>
      (await apiFetch<RulesView>('/api/referrals/rules', { signal })).data,
  });
}

export function useSubmitRules() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { config: ReferralRules; note?: string }) =>
      (
        await apiFetch<{ id: string; summary: string[] }>('/api/referrals/rules', {
          method: 'PUT',
          body: input,
        })
      ).data,
    onSuccess: refresh,
  });
}

export function useAffiliates(query: AffiliateQuery) {
  return useQuery({
    queryKey: referralKeys.affiliates(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<Paged<Affiliate>>('/api/referrals/affiliates', {
          query: clean(query),
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

export function useAddAffiliate() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { phone: string; name?: string; code?: string }) =>
      (await apiFetch<Affiliate>('/api/referrals/affiliates', { method: 'POST', body: input }))
        .data,
    onSuccess: refresh,
  });
}

export function useSetAffiliateStatus() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { id: string; status: AffiliateStatus; reason?: string }) =>
      (
        await apiFetch<Affiliate>(
          `/api/referrals/affiliates/${encodeURIComponent(input.id)}/status`,
          { method: 'POST', body: { status: input.status, reason: input.reason } },
        )
      ).data,
    onSuccess: refresh,
  });
}

export function useReferredOrders(query: ReferredOrderQuery, enabled = true) {
  return useQuery({
    queryKey: referralKeys.orders(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<ReferredOrdersPage>('/api/referrals/orders', {
          query: clean(query),
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
    enabled,
  });
}

/** Every referred order of a filter, a thousand at a time (the Excel export); at most `limit`. */
export async function fetchAllReferredOrders(
  filter: Omit<ReferredOrderQuery, 'page' | 'pageSize'>,
  limit = 20_000,
): Promise<{ rows: ReferredOrder[]; total: number }> {
  const rows: ReferredOrder[] = [];
  let total = 0;
  for (let page = 1; rows.length < limit; page++) {
    const result = (
      await apiFetch<Paged<ReferredOrder>>('/api/referrals/orders', {
        query: clean({ ...filter, page, pageSize: 1000 }),
        timeoutMs: 60_000,
      })
    ).data;
    total = result.total;
    rows.push(...result.rows);
    if (result.rows.length < 1000 || rows.length >= total) break;
  }
  return { rows: rows.slice(0, limit), total };
}

// ── Points & Rewards ───────────────────────────────────────────────────────

export function usePointsOverview(enabled = true) {
  return useQuery({
    queryKey: referralKeys.points,
    queryFn: async ({ signal }) =>
      (await apiFetch<PointsOverview>('/api/points/overview', { signal })).data,
    enabled,
  });
}

export function useConfigHistory(enabled = true) {
  return useQuery({
    queryKey: referralKeys.configHistory,
    queryFn: async ({ signal }) =>
      (await apiFetch<ConfigVersion[]>('/api/points/config/history', { signal })).data,
    enabled,
  });
}

export function useSubmitPointsConfig() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { config: PointsSettings; note?: string }) =>
      (
        await apiFetch<{ id: string; summary: string[] }>('/api/points/config', {
          method: 'PUT',
          body: input,
        })
      ).data,
    onSuccess: refresh,
  });
}

export function useWallets(query: WalletQuery, enabled = true) {
  return useQuery({
    queryKey: referralKeys.wallets(query),
    queryFn: async ({ signal }) =>
      (await apiFetch<Paged<Wallet>>('/api/points/wallets', { query: clean(query), signal })).data,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useLedger(query: LedgerQuery, enabled = true) {
  return useQuery({
    queryKey: referralKeys.ledger(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<Paged<LedgerEntry>>('/api/points/transactions', {
          query: clean(query),
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
    enabled,
  });
}

export function useSubmitAdjustment() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async (input: { phone: string; points: number; reason: string }) =>
      (await apiFetch<{ id: string }>('/api/points/adjustments', { method: 'POST', body: input }))
        .data,
    onSuccess: refresh,
  });
}

export function useReconcile() {
  return useMutation({
    mutationFn: async () =>
      (
        await apiFetch<ReconciliationReport>('/api/points/reconciliation', {
          method: 'POST',
          timeoutMs: 120_000,
        })
      ).data,
  });
}

/**
 * "Process now": the earnings run at once (what the job does every 5 minutes),
 * then every figure, list and wallet is read again.
 */
export function useRunEarnings() {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: async () =>
      (
        await apiFetch<EarningsRunResult>('/api/referrals/earnings/run', {
          method: 'POST',
          timeoutMs: 120_000,
        })
      ).data,
    onSuccess: refresh,
  });
}
