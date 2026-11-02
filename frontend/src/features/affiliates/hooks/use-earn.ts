'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type { EarnAction, EarnEntry, EarnOverview, ReferralStatus } from '../types';

/** Mini-app Earn hooks: component → hook → /api/earn, /api/referral-code → NestJS affiliates module. */
export const earnKeys = {
  all: ['earn'] as const,
  overview: ['earn', 'overview'] as const,
  entry: ['earn', 'entry'] as const,
  referral: ['earn', 'referral'] as const,
};

/** The screens show their own message, in the customer's words, when a call fails. */
const quiet = { backgroundErrorToast: false } as const;

/** Everything the Earn page shows. */
export function useEarnOverview() {
  return useQuery({
    queryKey: earnKeys.overview,
    queryFn: async ({ signal }) => (await apiFetch<EarnOverview>('/api/earn', { signal })).data,
    retry: 1,
    meta: quiet,
  });
}

/** Whether to show the Earn link (with a dot when money is available), and points for the shop. */
export function useEarnEntry() {
  return useQuery({
    queryKey: earnKeys.entry,
    queryFn: async ({ signal }) =>
      (await apiFetch<EarnEntry>('/api/earn', { query: { entry: '1' }, signal })).data,
    staleTime: 60_000,
    retry: false,
    meta: quiet,
  });
}

/** Whether the customer can still enter a referral code. */
export function useReferralStatus() {
  return useQuery({
    queryKey: earnKeys.referral,
    queryFn: async ({ signal }) =>
      (await apiFetch<ReferralStatus>('/api/referral-code', { signal })).data,
    staleTime: 60_000,
    retry: false,
    meta: quiet,
  });
}

export function useApplyReferralCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) =>
      (
        await apiFetch<{ success: true; affiliateName: string | null }>('/api/referral-code', {
          method: 'POST',
          body: { code },
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: earnKeys.all }),
  });
}

/**
 * One Earn action (get or change a code, withdraw, use points, confirm a
 * points delivery). The Earn page and the Earn link refresh afterwards, also
 * after a failure: a transfer the bank failed still changes what is shown.
 */
export function useEarnAction<T>() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: EarnAction) =>
      (await apiFetch<T>('/api/earn', { method: 'POST', body, timeoutMs: 180_000 })).data,
    onSettled: () => qc.invalidateQueries({ queryKey: earnKeys.all }),
  });
}

/** One id per confirmation: the server uses it so a repeated tap never spends twice. */
export function newRequestId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
