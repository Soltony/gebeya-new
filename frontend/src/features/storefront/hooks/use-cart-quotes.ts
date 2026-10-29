'use client';

import { useMemo } from 'react';
import { cartCount, groupByMerchant, useCart, type MerchantGroup } from '../lib/cart-store';
import type { Quote } from '../types';
import { useQuotes } from './use-storefront';

export interface PricedGroup extends MerchantGroup {
  /** The server's price (possibly for the previous quantities while `pending`). */
  quote: Quote | undefined;
  error: unknown;
  pending: boolean;
  /** The quote's total, or the estimate until there is one. */
  total: number;
  discount: number;
}

/**
 * The cart as the customer will be charged for it: grouped by merchant (each
 * group becomes one order) and priced by the server, which also applies the
 * stock and availability rules the order will be placed under.
 */
export function useCartQuotes(enabled = true) {
  const lines = useCart((s) => s.lines);
  const groups = useMemo(() => groupByMerchant(lines), [lines]);
  const results = useQuotes(
    groups.map((g) => g.request),
    enabled,
  );

  const priced: PricedGroup[] = groups.map((group, i) => {
    const result = results[i];
    // Queries are positional: after a shop leaves the cart, a placeholder may be another shop's.
    const quote = result?.data?.merchant.id === group.merchant.id ? result.data : undefined;
    const stale = !quote || !!result?.isPlaceholderData;
    return {
      ...group,
      quote,
      error: result?.error ?? null,
      pending: enabled && !result?.error && (stale || !!result?.isFetching),
      total: quote?.totalAmount ?? group.estimatedTotal,
      discount: quote?.lines.reduce((sum, l) => sum + l.discountAmount, 0) ?? 0,
    };
  });

  return {
    lines,
    groups: priced,
    count: cartCount(lines),
    total: priced.reduce((sum, g) => sum + g.total, 0),
    discount: priced.reduce((sum, g) => sum + g.discount, 0),
    hasErrors: priced.some((g) => g.error),
    /** Every group has a current, valid server price. */
    ready: priced.length > 0 && priced.every((g) => g.quote && !g.error && !g.pending),
  };
}
