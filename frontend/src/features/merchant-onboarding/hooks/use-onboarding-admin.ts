'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type { RegistrationPolicy } from '../lib/policy';
import type {
  ApplicationDetail,
  ApplicationList,
  ApplicationStatus,
  ApproveRequest,
  PolicyState,
  PolicyVersion,
  PolicyVersionSummary,
  SignInDetails,
} from '../types';

/** Staff hooks: component → hook → /api/merchant-onboarding → NestJS merchant-onboarding. */
export const onboardingKeys = {
  all: ['merchant-onboarding'] as const,
  policy: ['merchant-onboarding', 'policy'] as const,
  versions: ['merchant-onboarding', 'versions'] as const,
  version: (version: number) => ['merchant-onboarding', 'versions', version] as const,
  applications: (query: ApplicationQuery) =>
    ['merchant-onboarding', 'applications', query] as const,
  application: (id: string) => ['merchant-onboarding', 'application', id] as const,
};

const BASE = '/api/merchant-onboarding';

export interface ApplicationQuery {
  status?: ApplicationStatus;
  outcome?: 'PASS' | 'REVIEW' | 'DECLINE';
  search?: string;
  page: number;
  pageSize: number;
}

export function usePolicy() {
  return useQuery({
    queryKey: onboardingKeys.policy,
    queryFn: async ({ signal }) => (await apiFetch<PolicyState>(`${BASE}/policy`, { signal })).data,
  });
}

/** Submits a new version of the form and criteria for approval. */
export function useSubmitPolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { config: RegistrationPolicy; note: string }) =>
      (await apiFetch<{ id: string }>(`${BASE}/policy`, { method: 'PUT', body: input })).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: onboardingKeys.policy }),
  });
}

export function usePolicyVersions(enabled = true) {
  return useQuery({
    queryKey: onboardingKeys.versions,
    queryFn: async ({ signal }) =>
      (await apiFetch<PolicyVersionSummary[]>(`${BASE}/policy/versions`, { signal })).data,
    enabled,
  });
}

export function usePolicyVersion(version: number | null) {
  return useQuery({
    queryKey: onboardingKeys.version(version ?? 0),
    queryFn: async ({ signal }) =>
      (await apiFetch<PolicyVersion>(`${BASE}/policy/versions/${version}`, { signal })).data,
    enabled: version != null && version > 0,
  });
}

export function useApplications(query: ApplicationQuery) {
  return useQuery({
    queryKey: onboardingKeys.applications(query),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<ApplicationList>(`${BASE}/applications`, {
          query: {
            status: query.status,
            outcome: query.outcome,
            search: query.search || undefined,
            page: query.page,
            pageSize: query.pageSize,
          },
          signal,
        })
      ).data,
    placeholderData: keepPreviousData,
  });
}

export function useApplication(id: string) {
  return useQuery({
    queryKey: onboardingKeys.application(id),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<ApplicationDetail>(`${BASE}/applications/${encodeURIComponent(id)}`, {
          signal,
        })
      ).data,
  });
}

export type ApplicationAction =
  | { kind: 'request-info'; body: { message: string; fields: string[] } }
  | { kind: 'decline'; body: { reason: string } }
  | { kind: 'approve'; body: ApproveRequest }
  | { kind: 'reevaluate'; body?: undefined }
  | { kind: 'notes'; body: { message: string } };

/** A reviewer's action; the answer is the application as it now stands. */
export function useApplicationAction(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (action: ApplicationAction) =>
      (
        await apiFetch<ApplicationDetail>(
          `${BASE}/applications/${encodeURIComponent(id)}/${action.kind}`,
          { method: 'POST', body: action.body ?? {} },
        )
      ).data,
    onSuccess: async (detail) => {
      qc.setQueryData(onboardingKeys.application(id), detail);
      await qc.invalidateQueries({ queryKey: [...onboardingKeys.all, 'applications'] });
    },
  });
}

/**
 * Development SMS bypass only: the merchant user's sign-in details, which the
 * approval SMS would have carried. Each call sets a new temporary password.
 */
export function useTestSignIn(id: string) {
  return useMutation({
    mutationFn: async () =>
      (
        await apiFetch<SignInDetails>(
          `${BASE}/applications/${encodeURIComponent(id)}/test-sign-in`,
          { method: 'POST' },
        )
      ).data,
  });
}

/** Where staff open a document of an application. */
export const staffFileUrl = (id: string, fileId: string) =>
  `${BASE}/applications/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`;
