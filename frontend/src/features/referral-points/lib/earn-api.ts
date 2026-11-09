import { apiFetch } from '@/infrastructure/api/api-fetch';
import type { MyPoints, MyReferral, MyReferredOrder, Paged, QuotePoints } from '../types';

/**
 * Where a channel's Earn page and checkout read and write: the super-app mini
 * app (/api/earn, /api/bnpl/quote), the web shop (/api/store/earn,
 * /api/store/customer-quote) and the Telegram Mini App (/api/tg/earn,
 * /api/tg/orders/quote). Every channel reaches the same wallet and referral
 * code: the customer is their phone number.
 */
export interface EarnApi {
  /** Keeps each channel's cached answers apart. */
  key: string;
  referral(signal?: AbortSignal): Promise<MyReferral>;
  points(page: number, signal?: AbortSignal): Promise<MyPoints>;
  referredOrders(page: number, signal?: AbortSignal): Promise<Paged<MyReferredOrder>>;
  register(): Promise<{ code: string; name: string; status: string }>;
  validateCode(
    code: string,
    paymentType: 'DIRECT' | 'BNPL',
  ): Promise<{ code: string; affiliateName: string }>;
}

export interface CheckoutLine {
  itemId: string;
  quantity: number;
  variantId?: string | null;
  optionSelections: Array<{ optionValueId: string }>;
}

/** A basket priced with the points asked for taken off last. */
export interface QuoteWithPoints {
  /** After merchant and bank discounts. */
  totalBeforePoints: number;
  pointsDiscount: number;
  /** What is left to pay or finance. */
  totalAmount: number;
  /** The customer's points for this basket; null when unknown. */
  points: QuotePoints | null;
}

export interface CheckoutApi extends EarnApi {
  quote(
    input: {
      items: CheckoutLine[];
      paymentType: 'DIRECT' | 'BNPL';
      productId?: string | null;
      redeemPoints?: number;
    },
    signal?: AbortSignal,
  ): Promise<QuoteWithPoints>;
}

const page20 = (page: number) => ({ page, pageSize: 20 });

/** The super-app mini app (borrower session). */
export const miniAppEarnApi: CheckoutApi = {
  key: 'mini',
  referral: async (signal) => (await apiFetch<MyReferral>('/api/earn/referral', { signal })).data,
  points: async (page, signal) =>
    (await apiFetch<MyPoints>('/api/earn/points', { query: page20(page), signal })).data,
  referredOrders: async (page, signal) =>
    (
      await apiFetch<Paged<MyReferredOrder>>('/api/earn/referral/orders', {
        query: page20(page),
        signal,
      })
    ).data,
  register: async () =>
    (
      await apiFetch<{ code: string; name: string; status: string }>(
        '/api/earn/referral/register',
        { method: 'POST' },
      )
    ).data,
  validateCode: async (code, paymentType) =>
    (
      await apiFetch<{ code: string; affiliateName: string }>('/api/earn/validate-code', {
        method: 'POST',
        body: { code, paymentType },
      })
    ).data,
  quote: async ({ items, paymentType, productId, redeemPoints }, signal) =>
    (
      await apiFetch<QuoteWithPoints>('/api/bnpl/quote', {
        method: 'POST',
        body: {
          items,
          paymentType,
          productId: productId || undefined,
          redeemPoints: redeemPoints || undefined,
        },
        signal,
      })
    ).data,
};

/** The web shop (shopper session; direct orders only). */
export const webShopEarnApi: CheckoutApi = {
  key: 'web',
  referral: async (signal) =>
    (await apiFetch<{ referral: MyReferral }>('/api/store/earn', { signal })).data.referral,
  points: async (page, signal) =>
    (await apiFetch<MyPoints>('/api/store/earn/points', { query: { page }, signal })).data,
  referredOrders: async (page, signal) =>
    (
      await apiFetch<Paged<MyReferredOrder>>('/api/store/earn/orders', {
        query: { page },
        signal,
      })
    ).data,
  register: async () =>
    (
      await apiFetch<{ code: string; name: string; status: string }>('/api/store/earn/register', {
        method: 'POST',
      })
    ).data,
  validateCode: async (code) =>
    (
      await apiFetch<{ code: string; affiliateName: string }>('/api/store/earn/validate-code', {
        method: 'POST',
        body: { code },
      })
    ).data,
  quote: async ({ items, redeemPoints }, signal) =>
    (
      await apiFetch<QuoteWithPoints>('/api/store/customer-quote', {
        method: 'POST',
        body: { items, redeemPoints: redeemPoints || undefined },
        signal,
      })
    ).data,
};

/** The Telegram Mini App, through its signed fetcher (useTelegram().api). */
export function telegramEarnApi(
  api: <T>(path: string, init?: RequestInit) => Promise<T>,
): CheckoutApi {
  const post = (body?: unknown): RequestInit => ({
    method: 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    key: 'tg',
    referral: async (signal) =>
      (await api<{ referral: MyReferral }>('/api/tg/earn', { signal })).referral,
    points: (page, signal) => api<MyPoints>(`/api/tg/earn/points?page=${page}`, { signal }),
    referredOrders: (page, signal) =>
      api<Paged<MyReferredOrder>>(`/api/tg/earn/orders?page=${page}`, { signal }),
    register: () =>
      api<{ code: string; name: string; status: string }>('/api/tg/earn/register', post()),
    validateCode: (code) =>
      api<{ code: string; affiliateName: string }>('/api/tg/earn/validate-code', post({ code })),
    quote: async ({ items, redeemPoints }, signal) =>
      (
        await api<{ quote: QuoteWithPoints }>('/api/tg/orders/quote', {
          ...post({ items, redeemPoints: redeemPoints || undefined }),
          signal,
        })
      ).quote,
  };
}
