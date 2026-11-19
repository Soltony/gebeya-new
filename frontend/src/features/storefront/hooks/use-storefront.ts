'use client';

import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo } from 'react';
import { apiFetch } from '@/infrastructure/api/api-fetch';
import { useMyPoints } from '@/features/referral-points/hooks/use-earn';
import { webShopEarnApi } from '@/features/referral-points/lib/earn-api';
import { localizeItem } from '@/shared/i18n/bilingual';
import { hasNews, useSeenOrders } from '../lib/seen-orders';
import { isSignedOut } from '../lib/store-errors';
import type {
  CartRequest,
  PlaceOrderRequest,
  Catalog,
  CatalogFilters,
  ItemDetail,
  OtpSent,
  Quote,
  StoreOrder,
} from '../types';

/** Web shop hooks: component → hook → /api/store → NestJS storefront module. */
export const storeKeys = {
  catalog: (filters: CatalogFilters) => ['store', 'catalog', filters] as const,
  item: (id: string) => ['store', 'item', id] as const,
  quote: (request: CartRequest | null) => ['store', 'quote', request] as const,
  session: ['store', 'session'] as const,
  earnProgram: ['store', 'earn-program'] as const,
  orders: ['store', 'orders'] as const,
  order: (id: string) => ['store', 'orders', id] as const,
  payment: (id: string) => ['store', 'orders', id, 'payment'] as const,
};

const BASE = '/api/store';
const quiet = { backgroundErrorToast: false } as const;

/**
 * Items carry the merchant's Amharic name and description too: in Amharic the
 * catalog and item hooks put them in `name` and `description` (English when
 * none was entered), so every card, search result and cart line shows them.
 */
export function useCatalog(filters: CatalogFilters = {}) {
  const locale = useLocale();
  const select = useCallback(
    (catalog: Catalog): Catalog => ({
      ...catalog,
      items: catalog.items.map((item) => localizeItem(item, locale)),
    }),
    [locale],
  );
  return useQuery({
    queryKey: storeKeys.catalog(filters),
    queryFn: async ({ signal }) =>
      (
        await apiFetch<Catalog>(`${BASE}/catalog`, {
          query: {
            search: filters.search || undefined,
            categoryId: filters.categoryId || undefined,
            merchantId: filters.merchantId || undefined,
          },
          signal,
        })
      ).data,
    select,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
  });
}

export function useItem(id: string) {
  const locale = useLocale();
  const select = useCallback((item: ItemDetail) => localizeItem(item, locale), [locale]);
  return useQuery({
    queryKey: storeKeys.item(id),
    queryFn: async ({ signal }) =>
      (await apiFetch<ItemDetail>(`${BASE}/catalog/${encodeURIComponent(id)}`, { signal })).data,
    select,
    staleTime: 60_000,
  });
}

const fetchQuote = async (request: CartRequest, signal?: AbortSignal) =>
  (await apiFetch<Quote>(`${BASE}/quote`, { method: 'POST', body: request, signal })).data;

/** The server's price for one merchant's items: what the order will be placed for. */
export function useQuote(request: CartRequest | null) {
  return useQuery({
    queryKey: storeKeys.quote(request),
    queryFn: ({ signal }) => fetchQuote(request!, signal),
    enabled: !!request && request.items.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
    retry: false,
    meta: quiet,
  });
}

/** One quote per merchant group of the cart. */
export function useQuotes(requests: CartRequest[], enabled = true) {
  return useQueries({
    queries: requests.map((request) => ({
      enabled,
      queryKey: storeKeys.quote(request),
      queryFn: ({ signal }: { signal: AbortSignal }) => fetchQuote(request, signal),
      placeholderData: keepPreviousData,
      staleTime: 15_000,
      retry: false,
      meta: quiet,
    })),
  });
}

/** Switches the interface language (the preference cookie), then re-renders the page. */
export function useSetLocale() {
  const router = useRouter();
  return useMutation({
    mutationFn: (locale: string) => apiFetch('/api/locale', { method: 'POST', body: { locale } }),
    onSuccess: () => router.refresh(),
  });
}

// ── The shopper (phone verified by a one-time code) ───────────────────────────

export function useShopper() {
  return useQuery({
    queryKey: storeKeys.session,
    queryFn: async ({ signal }) =>
      (await apiFetch<{ phone: string | null }>(`${BASE}/auth/session`, { signal })).data,
    staleTime: 60_000,
    meta: quiet,
  });
}

/**
 * Whether the shop shows its way to Points & referrals (header, tab bar,
 * footer, account menu): once the program runs (codes accepted or points
 * spendable at checkout), or while the signed-in shopper still has points.
 * `spendable`: the shopper has points to use at checkout.
 */
export function useStoreEarn() {
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const program = useQuery({
    queryKey: storeKeys.earnProgram,
    queryFn: async ({ signal }) =>
      (
        await apiFetch<{ open: boolean; redemptionEnabled: boolean }>(`${BASE}/earn/program`, {
          signal,
        })
      ).data,
    staleTime: 5 * 60_000,
    retry: false,
    meta: quiet,
  });
  const points = useMyPoints(1, webShopEarnApi, signedIn);
  const mine = signedIn ? points.data : undefined;
  const available = mine?.availablePoints ?? 0;
  return {
    visible:
      !!program.data?.open ||
      !!program.data?.redemptionEnabled ||
      available > 0 ||
      (mine?.pendingPoints ?? 0) > 0,
    spendable: !!mine?.redemptionEnabled && available > 0,
  };
}

export function useRequestCode() {
  return useMutation({
    mutationFn: async (phone: string) =>
      (await apiFetch<OtpSent>(`${BASE}/auth/code`, { method: 'POST', body: { phone } })).data,
  });
}

export function useVerifyCode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { phone: string; code: string }) =>
      (await apiFetch<{ phone: string }>(`${BASE}/auth/verify`, { method: 'POST', body: input }))
        .data,
    onSuccess: async ({ phone }) => {
      qc.setQueryData(storeKeys.session, { phone });
      await qc.invalidateQueries({ queryKey: storeKeys.orders });
    },
  });
}

export function useSignOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => apiFetch(`${BASE}/auth/session`, { method: 'DELETE' }),
    onSettled: () => {
      qc.setQueryData(storeKeys.session, { phone: null });
      qc.removeQueries({ queryKey: storeKeys.orders });
    },
  });
}

/** A 401 from an order call means the session ended: show the sign-in step again. */
function useSignedOutOn(error: unknown) {
  const qc = useQueryClient();
  useEffect(() => {
    if (isSignedOut(error)) qc.setQueryData(storeKeys.session, { phone: null });
  }, [error, qc]);
}

// ── Orders ────────────────────────────────────────────────────────────────────

export function useOrders(enabled: boolean) {
  const query = useQuery({
    queryKey: storeKeys.orders,
    queryFn: async ({ signal }) =>
      (await apiFetch<StoreOrder[]>(`${BASE}/orders`, { signal })).data,
    enabled,
    refetchInterval: 60_000,
    meta: quiet,
  });
  useSignedOutOn(query.error);
  return query;
}

/**
 * Ids of the shopper's orders with news they haven't opened yet (see
 * lib/seen-orders): the badge on Orders and the marks on My orders. Empty
 * when signed out, and until this browser's seen list has loaded.
 */
export function useOrderNews(): ReadonlySet<string> {
  const shopper = useShopper();
  const signedIn = !!shopper.data?.phone;
  const { data } = useOrders(signedIn);
  const seen = useSeenOrders((s) => s.seen);
  const ready = useSeenOrders((s) => s.ready);
  return useMemo(
    () =>
      new Set(
        ready && signedIn && data ? data.filter((o) => hasNews(o, seen)).map((o) => o.id) : [],
      ),
    [data, ready, seen, signedIn],
  );
}

/** An order fetched on its own also updates its entry in My orders (and so the Orders badge). */
function updateListedOrder(qc: QueryClient, order: StoreOrder) {
  qc.setQueryData<StoreOrder[]>(storeKeys.orders, (list) =>
    list?.map((o) => (o.id === order.id ? order : o)),
  );
}

/** Merchants update the status from the admin panel: an open order page stays current. */
const ORDER_REFRESH_MS = 20_000;

export function useOrder(id: string, enabled: boolean) {
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: storeKeys.order(id),
    queryFn: async ({ signal }) => {
      const order = (
        await apiFetch<StoreOrder>(`${BASE}/orders/${encodeURIComponent(id)}`, { signal })
      ).data;
      updateListedOrder(qc, order);
      return order;
    },
    enabled,
    refetchInterval: ({ state }) =>
      state.data?.status === 'DELIVERED' || state.data?.status === 'CANCELLED'
        ? false
        : ORDER_REFRESH_MS,
    meta: quiet,
  });
  useSignedOutOn(query.error);
  return query;
}

/**
 * Polls the payment while a prompt is out: the server asks the bank about it
 * after answering, so each poll shows what the previous one settled.
 */
export function usePaymentPoll(id: string, interval: number | false) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: storeKeys.payment(id),
    queryFn: async ({ signal }) => {
      const order = (
        await apiFetch<StoreOrder>(`${BASE}/orders/${encodeURIComponent(id)}/pay`, {
          signal,
          background: true,
        })
      ).data;
      qc.setQueryData(storeKeys.order(id), order);
      updateListedOrder(qc, order);
      return order;
    },
    enabled: interval !== false,
    refetchInterval: interval,
    meta: quiet,
  });
}

export function usePlaceOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (request: PlaceOrderRequest) =>
      (
        await apiFetch<{ id: string; status: string; paymentType?: string; prepaid?: boolean }>(
          `${BASE}/orders`,
          { method: 'POST', body: request },
        )
      ).data,
    onSuccess: (order) => {
      // The shopper is looking at it right now: a new order is not news to them.
      useSeenOrders.getState().markSeen(order.id, order.status);
      return qc.invalidateQueries({ queryKey: storeKeys.orders, exact: true });
    },
    onError: (error) => {
      if (isSignedOut(error)) qc.setQueryData(storeKeys.session, { phone: null });
    },
  });
}

export function useCancelOrder(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch(`${BASE}/orders/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: { reason: 'Cancelled by customer' },
      }),
    onSettled: async () => {
      await qc.invalidateQueries({ queryKey: storeKeys.order(id) });
      await qc.invalidateQueries({ queryKey: storeKeys.orders, exact: true });
    },
  });
}

/** Starts paying; `method` is "nib" or "yagout" (order.payment.methods). YagoutPay's page is then at order.payment.checkoutUrl. */
export function usePay(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (method: string) =>
      (
        await apiFetch<StoreOrder>(`${BASE}/orders/${encodeURIComponent(id)}/pay`, {
          method: 'POST',
          body: { method },
          // The bank can take up to a minute to accept the prompt (NIB_PUSH_TRANSFER_TIMEOUT_SECONDS).
          timeoutMs: 120_000,
        })
      ).data,
    onSuccess: (order) => {
      qc.setQueryData(storeKeys.order(id), order);
      updateListedOrder(qc, order);
    },
    onError: () => qc.invalidateQueries({ queryKey: storeKeys.order(id) }),
  });
}

/** usePay for an order placed a moment ago ("Buy now"): the order id comes with each call. */
export function usePayOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, method }: { id: string; method: string }) =>
      (
        await apiFetch<StoreOrder>(`${BASE}/orders/${encodeURIComponent(id)}/pay`, {
          method: 'POST',
          body: { method },
          // The bank can take up to a minute to accept the prompt (NIB_PUSH_TRANSFER_TIMEOUT_SECONDS).
          timeoutMs: 120_000,
        })
      ).data,
    onSuccess: (order) => {
      qc.setQueryData(storeKeys.order(order.id), order);
      updateListedOrder(qc, order);
    },
    onError: (_error, { id }) => qc.invalidateQueries({ queryKey: storeKeys.order(id) }),
  });
}

/** An order paid entirely with points: text its delivery code (devCode only when SMS is bypassed). */
export function useSendDeliveryCode(id: string) {
  return useMutation({
    mutationFn: async () =>
      (
        await apiFetch<{ sent: true; devCode?: string }>(
          `${BASE}/orders/${encodeURIComponent(id)}/delivery-code`,
          { method: 'POST' },
        )
      ).data,
  });
}

/** An order paid entirely with points: confirm the delivery with its code. */
export function useConfirmDelivery(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) =>
      (
        await apiFetch<StoreOrder>(`${BASE}/orders/${encodeURIComponent(id)}/confirm-delivery`, {
          method: 'POST',
          body: { code },
        })
      ).data,
    onSuccess: (order) => {
      qc.setQueryData(storeKeys.order(id), order);
      void qc.invalidateQueries({ queryKey: storeKeys.orders, exact: true });
    },
  });
}
