'use client';

import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import type {
  StockCountRequest,
  StockFilters,
  StockLocationOption,
  StockLevel,
  StockMovement,
} from '../types';

export const stockKeys = {
  all: ['stock'] as const,
  levels: (filters: StockFilters) => ['stock', 'levels', filters] as const,
  movements: (filters: StockFilters & { take?: number }) =>
    ['stock', 'movements', filters] as const,
  locations: ['stock', 'locations'] as const,
};

function filterQuery(filters: StockFilters & { take?: number }) {
  return {
    itemId: filters.itemId || undefined,
    merchantId: filters.merchantId || undefined,
    locationId: filters.locationId || undefined,
    lowOnly: filters.lowOnly ? '1' : undefined,
    take: filters.take,
  };
}

/** Stock rows, scoped by the backend to what the user may see. */
export function useStockLevels(filters: StockFilters, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: stockKeys.levels(filters),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<{ levels: StockLevel[] }>('/api/inventory', {
          query: filterQuery(filters),
          signal,
        })
      ).data.levels,
    enabled: options.enabled ?? true,
    placeholderData: keepPreviousData,
  });
}

/** The stock history, newest first. */
export function useStockMovements(filters: StockFilters & { take?: number }) {
  return useQuery({
    queryKey: stockKeys.movements(filters),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<{ movements: StockMovement[] }>('/api/inventory/movements', {
          query: filterQuery(filters),
          signal,
        })
      ).data.movements,
    placeholderData: keepPreviousData,
  });
}

/** Stock locations the user may see (merchant users: their own). */
export function useStockLocations() {
  return useQuery({
    queryKey: stockKeys.locations,
    queryFn: async ({ signal }) =>
      (await apiFetch<StockLocationOption[]>('/api/branches/locations', { signal })).data,
    staleTime: 60_000,
  });
}

/** Merchants for the stock filter (staff who are not merchant users). */
export function useMerchantOptions(enabled: boolean) {
  return useQuery({
    queryKey: ['stock', 'merchants'],
    queryFn: async ({ signal }) =>
      (await apiFetch<Array<{ id: string; name: string }>>('/api/merchants/options', { signal }))
        .data,
    enabled,
    staleTime: 60_000,
  });
}

/** Applies a stock count; every stock view is refreshed after it. */
export function useSaveStock() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (request: StockCountRequest) =>
      (
        await apiFetch<{ changed: number; removed: number }>('/api/inventory', {
          method: 'POST',
          body: request,
        })
      ).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: stockKeys.all }),
  });
}
