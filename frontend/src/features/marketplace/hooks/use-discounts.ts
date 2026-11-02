'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type { DiscountChange, DiscountRequest, DiscountsData } from '../types';

export const discountKeys = {
  all: ['discounts'] as const,
  list: ['discounts', 'list'] as const,
  changes: ['discounts', 'changes'] as const,
};

/** Discounts the user may see, with usage, the form's options and what the user may create. */
export function useDiscounts() {
  return useQuery({
    queryKey: discountKeys.list,
    queryFn: async ({ signal }) =>
      (await apiFetch<DiscountsData>('/api/merchants/discount-rules', { signal })).data,
  });
}

/** The user's own discount changes, pending or rejected. */
export function useDiscountChanges() {
  return useQuery({
    queryKey: discountKeys.changes,
    queryFn: async ({ signal }) =>
      (await apiFetch<DiscountChange[]>('/api/merchants/pending-changes', { signal })).data.filter(
        (change) => change.entityType === 'MerchantDiscountRule',
      ),
  });
}

/**
 * Submits a new discount (no id) or a change to one for approval. A change
 * may name only what changes (e.g. `{ id, status }` to pause it).
 */
export function useSubmitDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (request: DiscountRequest | (Partial<DiscountRequest> & { id: string })) =>
      (
        await apiFetch<unknown>('/api/merchants/discount-rules', {
          method: request.id ? 'PUT' : 'POST',
          body: request,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: discountKeys.all }),
  });
}

/** Submits a discount's removal for approval. */
export function useDeleteDiscount() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (
        await apiFetch<unknown>('/api/merchants/discount-rules', {
          method: 'DELETE',
          query: { id },
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: discountKeys.all }),
  });
}
