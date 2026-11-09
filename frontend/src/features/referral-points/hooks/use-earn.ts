'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { miniAppEarnApi, type EarnApi } from '../lib/earn-api';

/**
 * The customer's Earn hooks, for any channel: component → hook → the
 * channel's EarnApi (mini app, web shop, Telegram) → NestJS referrals and points.
 */
export const earnKeys = {
  all: (api: EarnApi) => ['earn-v2', api.key] as const,
  referral: (api: EarnApi) => ['earn-v2', api.key, 'referral'] as const,
  orders: (api: EarnApi, page: number) => ['earn-v2', api.key, 'orders', page] as const,
  points: (api: EarnApi, page: number) => ['earn-v2', api.key, 'points', page] as const,
};

/** The screens show their own message, in the customer's words, when a call fails. */
const quiet = { backgroundErrorToast: false } as const;

/** My code, or whether I can get one, and how the program works. */
export function useMyReferral(api: EarnApi = miniAppEarnApi, enabled = true) {
  return useQuery({
    queryKey: earnKeys.referral(api),
    queryFn: ({ signal }) => api.referral(signal),
    staleTime: 60_000,
    retry: 1,
    enabled,
    meta: quiet,
  });
}

/** My points and their history. */
export function useMyPoints(page = 1, api: EarnApi = miniAppEarnApi, enabled = true) {
  return useQuery({
    queryKey: earnKeys.points(api, page),
    queryFn: ({ signal }) => api.points(page, signal),
    staleTime: 30_000,
    placeholderData: keepPreviousData,
    retry: 1,
    enabled,
    meta: quiet,
  });
}

/** Orders placed with my code. */
export function useMyReferredOrders(page = 1, api: EarnApi = miniAppEarnApi, enabled = true) {
  return useQuery({
    queryKey: earnKeys.orders(api, page),
    queryFn: ({ signal }) => api.referredOrders(page, signal),
    placeholderData: keepPreviousData,
    enabled,
    retry: 1,
    meta: quiet,
  });
}

export function useRegisterReferral(api: EarnApi = miniAppEarnApi) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.register(),
    onSuccess: () => qc.invalidateQueries({ queryKey: earnKeys.all(api) }),
    meta: quiet,
  });
}

/** Checks a referral code before the order is placed (the code is checked again then). */
export function useValidateCode(api: EarnApi = miniAppEarnApi) {
  return useMutation({
    mutationFn: (input: { code: string; paymentType: 'DIRECT' | 'BNPL' }) =>
      api.validateCode(input.code, input.paymentType),
    meta: quiet,
  });
}
