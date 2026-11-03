'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { storeKeys } from '@/features/storefront/hooks/use-storefront';
import { isSignedOut } from '@/features/storefront/lib/store-errors';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type { Answers } from '../lib/engine';
import type { ApplicantFile, ApplicantState, PublicForm, SignInDetails } from '../types';

/** "Sell on Gebeya" hooks: component → hook → /api/store/merchant-application → NestJS. */
export const sellKeys = {
  form: ['sell', 'form'] as const,
  mine: ['sell', 'application'] as const,
};

const BASE = '/api/store/merchant-application';
const quiet = { backgroundErrorToast: false } as const;

/** A 401 means the shopper session ended: the page asks for the phone again. */
function useSignedOutOn(error: unknown) {
  const qc = useQueryClient();
  useEffect(() => {
    if (isSignedOut(error)) qc.setQueryData(storeKeys.session, { phone: null });
  }, [error, qc]);
}

export function useApplicationForm() {
  return useQuery({
    queryKey: sellKeys.form,
    queryFn: async ({ signal }) => (await apiFetch<PublicForm>(`${BASE}/form`, { signal })).data,
    staleTime: 60_000,
    meta: quiet,
  });
}

/** The verified phone's application (null before the first). */
export function useMyApplication(enabled: boolean) {
  const query = useQuery({
    queryKey: sellKeys.mine,
    queryFn: async ({ signal }) => (await apiFetch<ApplicantState>(BASE, { signal })).data,
    enabled,
    // Staff decide while the applicant waits: an open status page stays current.
    refetchInterval: ({ state }) =>
      state.data?.application?.status === 'IN_REVIEW' ||
      state.data?.application?.status === 'APPROVAL_PENDING'
        ? 60_000
        : false,
    meta: quiet,
  });
  useSignedOutOn(query.error);
  return query;
}

function useApplicationMutation<I>(run: (input: I) => Promise<ApplicantState>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: run,
    onSuccess: (state) => qc.setQueryData(sellKeys.mine, state),
    onError: (error) => {
      if (isSignedOut(error)) qc.setQueryData(storeKeys.session, { phone: null });
    },
  });
}

/** Saves the answers (a draft starts on the first save). */
export function useSaveAnswers() {
  return useApplicationMutation(
    async (answers: Answers) =>
      (await apiFetch<ApplicantState>(BASE, { method: 'PUT', body: { answers }, background: true }))
        .data,
  );
}

export function useSubmitApplication() {
  return useApplicationMutation(
    async (input: { confirmDecline?: boolean }) =>
      (await apiFetch<ApplicantState>(`${BASE}/submit`, { method: 'POST', body: input })).data,
  );
}

export function useWithdrawApplication() {
  return useApplicationMutation(
    async () => (await apiFetch<ApplicantState>(`${BASE}/withdraw`, { method: 'POST' })).data,
  );
}

/**
 * Development SMS bypass only: the sign-in details the approval SMS would have
 * carried. Each call sets a new temporary password.
 */
export function useTestSignIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await apiFetch<SignInDetails>(`${BASE}/test-sign-in`, { method: 'POST' })).data,
    onError: (error) => {
      if (isSignedOut(error)) qc.setQueryData(storeKeys.session, { phone: null });
    },
  });
}

/** The file's content as base64 (without the data URL prefix). */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('The file could not be read'));
    reader.readAsDataURL(file);
  });
}

export function useUploadFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ fieldKey, file }: { fieldKey: string; file: File }) =>
      (
        await apiFetch<ApplicantFile>(`${BASE}/files`, {
          method: 'POST',
          body: { fieldKey, fileName: file.name, content: await readBase64(file) },
          timeoutMs: 120_000,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: sellKeys.mine }),
  });
}

export function useRemoveFile() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      apiFetch(`${BASE}/files/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    onSettled: () => qc.invalidateQueries({ queryKey: sellKeys.mine }),
  });
}

/** Where the applicant opens one of their files. */
export const applicantFileUrl = (id: string) => `${BASE}/files/${encodeURIComponent(id)}`;
