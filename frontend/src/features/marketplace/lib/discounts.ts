import type {
  DiscountOptions,
  DiscountRequest,
  DiscountRule,
  DiscountScope,
  DiscountState,
  DiscountTier,
  DiscountTierBasis,
  DiscountType,
} from '../types';
import type { Translate } from '@/shared/i18n/translate';

/**
 * Discount screen helpers. How discounts are applied is the backend's
 * (marketplace/domain/discount-engine.ts); these only describe and edit them.
 */

export function formatEtb(amount: number): string {
  return `${new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount)} ETB`;
}

/** The discount types the form offers; their names are `type.<TYPE>` in marketplace.discounts. */
export const DISCOUNT_TYPES: readonly DiscountType[] = ['PERCENTAGE', 'FIXED', 'FIXED_ORDER'];

/** "Active", "Scheduled", "Ended", "Paused" (`state.<STATE>` in marketplace.discounts). */
export function stateLabel(state: DiscountState, t: Translate): string {
  return t(`state.${state}`);
}

export const STATE_STYLES: Record<DiscountState, string> = {
  ACTIVE: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  SCHEDULED: 'border-blue-300 bg-blue-50 text-blue-700',
  EXPIRED: 'border-slate-300 bg-slate-50 text-slate-600',
  INACTIVE: 'border-amber-300 bg-amber-50 text-amber-800',
};

/** A discount value on its own: "10%", "100.00 ETB". */
export function formatDiscountValue(type: string, value: number): string {
  return type === 'PERCENTAGE' ? `${value}%` : formatEtb(value);
}

/**
 * "10% off (up to 500.00 ETB)", "100.00 ETB off each item", "500.00 ETB off the
 * order"; a tiered discount gives its range of values: "5–15% off · 3 tiers".
 */
export function describeValue(
  rule: Pick<DiscountRule, 'type' | 'value' | 'maxDiscountAmount' | 'tiers'>,
  t: Translate,
): string {
  const tiers = rule.tiers?.length ? rule.tiers : null;
  const values = tiers ? tiers.map((tier) => tier.value) : [rule.value];
  const low = Math.min(...values);
  const high = Math.max(...values);
  const amount = low === high ? formatEtb(low) : `${formatEtb(low)}–${formatEtb(high)}`;
  const capped = (text: string) =>
    rule.maxDiscountAmount
      ? t('value.capped', { text, cap: formatEtb(rule.maxDiscountAmount) })
      : text;
  const counted = (text: string) =>
    tiers ? t('value.tiered', { text, count: tiers.length }) : text;
  switch (rule.type) {
    case 'PERCENTAGE':
      return counted(
        capped(low === high ? t('value.percent', { low }) : t('value.percentRange', { low, high })),
      );
    case 'FIXED':
      return counted(capped(t('value.offEachItem', { amount })));
    case 'FIXED_ORDER':
      return counted(t('value.offOrder', { amount }));
    default:
      return t('value.buyXGetY');
  }
}

/** One tier's range: "2–4 items", "10 or more items", "1,000.00–4,999.99 ETB", "5,000.00 ETB or more". */
export function describeTierRange(
  basis: DiscountTierBasis,
  tier: Pick<DiscountTier, 'from' | 'to'>,
  t: Translate,
) {
  if (basis === 'QUANTITY') {
    if (tier.to === null) return t('range.itemsOrMore', { from: tier.from });
    return tier.from === tier.to
      ? t('range.items', { from: tier.from })
      : t('range.itemsBetween', { from: tier.from, to: tier.to });
  }
  if (tier.to === null) return t('range.amountOrMore', { from: formatEtb(tier.from) });
  return `${formatEtb(tier.from)}–${formatEtb(tier.to)}`;
}

/** A tiered discount's ranges with their values ("2–4 items: 5%"), or null for one value. */
export function describeTiers(
  rule: Pick<DiscountRule, 'type' | 'tierBasis' | 'tiers'>,
  t: Translate,
): string[] | null {
  if (!rule.tiers?.length || !rule.tierBasis) return null;
  const basis = rule.tierBasis;
  return rule.tiers.map(
    (tier) => `${describeTierRange(basis, tier, t)}: ${formatDiscountValue(rule.type, tier.value)}`,
  );
}

/** The order's condition, counted over the items the discount covers. */
export function describeCondition(
  rule: Pick<DiscountRule, 'minQuantity' | 'minAmount' | 'tierBasis' | 'tiers'>,
  t: Translate,
): string {
  if (rule.tiers?.length) {
    return rule.tierBasis === 'AMOUNT'
      ? t('condition.tiersByAmount')
      : t('condition.tiersByQuantity');
  }
  const quantity = rule.minQuantity > 1 ? t('range.itemsOrMore', { from: rule.minQuantity }) : null;
  const amount = rule.minAmount
    ? t('range.amountOrMore', { from: formatEtb(rule.minAmount) })
    : null;
  if (quantity && amount) return t('condition.orderOfBoth', { quantity, amount });
  const condition = quantity ?? amount;
  if (condition) return t('condition.orderOf', { condition });
  return t('condition.noMinimum');
}

function names(
  ids: readonly string[],
  list: ReadonlyArray<{ id: string; name: string }>,
  t: Translate,
): string {
  const byId = new Map(list.map((entry) => [entry.id, entry.name]));
  const shown = ids.slice(0, 3).map((id) => byId.get(id) ?? t('removed'));
  return ids.length > 3 ? `${shown.join(', ')} +${ids.length - 3}` : shown.join(', ');
}

/** Which products: every one, or the listed categories and items. */
export function describeProducts(
  rule: Pick<DiscountRule, 'categoryIds' | 'itemIds'>,
  options: Pick<DiscountOptions, 'categories' | 'items'>,
  t: Translate,
): string {
  if (!rule.categoryIds && !rule.itemIds) return t('products.all');
  const parts: string[] = [];
  if (rule.categoryIds)
    parts.push(t('products.categories', { names: names(rule.categoryIds, options.categories, t) }));
  if (rule.itemIds)
    parts.push(t('products.items', { names: names(rule.itemIds, options.items, t) }));
  return parts.join(' · ');
}

/** Whose products: the owning merchant's, or the merchants a bank discount reaches. */
export function describeMerchants(
  rule: Pick<DiscountRule, 'scope' | 'merchant' | 'merchantIds'>,
  options: Pick<DiscountOptions, 'merchants'>,
  t: Translate,
): string {
  if (rule.scope === 'MERCHANT') return rule.merchant?.name ?? t('merchants.merchant');
  if (!rule.merchantIds) return t('merchants.every');
  return names(rule.merchantIds, options.merchants, t);
}

export function describeSchedule(
  rule: Pick<DiscountRule, 'startDate' | 'endDate'>,
  t: Translate,
): string {
  if (rule.startDate && rule.endDate)
    return t('schedule.between', { start: rule.startDate, end: rule.endDate });
  if (rule.startDate) return t('schedule.from', { start: rule.startDate });
  if (rule.endDate) return t('schedule.until', { end: rule.endDate });
  return t('schedule.noEnd');
}

/** One tier row as the form edits it (text until saved; `to` empty: no upper limit). */
export interface TierRow {
  from: string;
  to: string;
  value: string;
}

/** The most tiers a discount can have (the backend's MAX_DISCOUNT_TIERS). */
export const MAX_TIERS = 10;

/** The next range starts just above the previous one: one item, or one cent. */
const TIER_STEP: Record<DiscountTierBasis, number> = { QUANTITY: 1, AMOUNT: 0.01 };

const nextFrom = (basis: DiscountTierBasis, to: string): string => {
  const n = number(to);
  if (!Number.isFinite(n)) return '';
  return String(Math.round((n + TIER_STEP[basis]) * 100) / 100);
};

/** Sets a tier's "to"; the next tier starts just above it unless its start was typed in. */
export function setTierTo(
  rows: readonly TierRow[],
  index: number,
  to: string,
  basis: DiscountTierBasis,
): TierRow[] {
  const next = rows.map((row) => ({ ...row }));
  const previousTo = next[index]!.to;
  next[index]!.to = to;
  const following = next[index + 1];
  if (following && (following.from === '' || following.from === nextFrom(basis, previousTo))) {
    following.from = nextFrom(basis, to);
  }
  return next;
}

/** Adds a tier after the last, starting just above it (a last tier without a limit gets none first). */
export function addTier(rows: readonly TierRow[], basis: DiscountTierBasis): TierRow[] {
  const last = rows[rows.length - 1];
  return [...rows, { from: last ? nextFrom(basis, last.to) : '1', to: '', value: '' }];
}

/** Starting tiers for each basis: 2–4 items then 5 or more; 1,000–4,999.99 ETB then 5,000 or more. */
export function defaultTiers(basis: DiscountTierBasis): TierRow[] {
  return basis === 'QUANTITY'
    ? [
        { from: '2', to: '4', value: '' },
        { from: '5', to: '', value: '' },
      ]
    : [
        { from: '1000', to: '4999.99', value: '' },
        { from: '5000', to: '', value: '' },
      ];
}

/** What the form edits; inputs hold text until saved. */
export interface DiscountForm {
  scope: DiscountScope;
  /** Merchant discounts: the owner. */
  merchantId: string;
  name: string;
  type: DiscountType;
  /** One value for every order, or tiers: a value per range of items or amount. */
  pricing: 'SINGLE' | 'TIERED';
  value: string;
  tierBasis: DiscountTierBasis;
  tiers: TierRow[];
  maxDiscountAmount: string;
  /** Bank discounts: every merchant, or the selected ones. */
  merchantMode: 'ALL' | 'SELECTED';
  merchantIds: string[];
  productMode: 'ALL' | 'CATEGORIES' | 'ITEMS';
  categoryIds: string[];
  itemIds: string[];
  condition: 'NONE' | 'QUANTITY' | 'AMOUNT';
  minQuantity: string;
  minAmount: string;
  stackable: boolean;
  startDate: string;
  endDate: string;
  active: boolean;
}

export function emptyDiscountForm(scope: DiscountScope, merchantId = ''): DiscountForm {
  return {
    scope,
    merchantId,
    name: '',
    type: 'PERCENTAGE',
    pricing: 'SINGLE',
    value: '',
    tierBasis: 'QUANTITY',
    tiers: defaultTiers('QUANTITY'),
    maxDiscountAmount: '',
    merchantMode: 'ALL',
    merchantIds: [],
    productMode: 'ALL',
    categoryIds: [],
    itemIds: [],
    condition: 'NONE',
    minQuantity: '2',
    minAmount: '',
    stackable: true,
    startDate: '',
    endDate: '',
    active: true,
  };
}

const isDiscountType = (type: string): type is DiscountType =>
  type === 'PERCENTAGE' || type === 'FIXED' || type === 'FIXED_ORDER';

export function discountFormOf(rule: DiscountRule): DiscountForm {
  const tiered = !!rule.tiers?.length && !!rule.tierBasis;
  const tierBasis = rule.tierBasis ?? 'QUANTITY';
  return {
    scope: rule.scope,
    merchantId: rule.merchantId ?? '',
    name: rule.name,
    // Buy X get Y rules must be given a type that is applied.
    type: isDiscountType(rule.type) ? rule.type : 'PERCENTAGE',
    pricing: tiered ? 'TIERED' : 'SINGLE',
    value: isDiscountType(rule.type) ? String(rule.value) : '',
    tierBasis,
    tiers: tiered
      ? rule.tiers!.map((t) => ({
          from: String(t.from),
          to: t.to === null ? '' : String(t.to),
          value: String(t.value),
        }))
      : defaultTiers(tierBasis),
    maxDiscountAmount: rule.maxDiscountAmount ? String(rule.maxDiscountAmount) : '',
    merchantMode: rule.merchantIds ? 'SELECTED' : 'ALL',
    merchantIds: rule.merchantIds ?? [],
    productMode: rule.itemIds ? 'ITEMS' : rule.categoryIds ? 'CATEGORIES' : 'ALL',
    categoryIds: rule.categoryIds ?? [],
    itemIds: rule.itemIds ?? [],
    condition: rule.minAmount ? 'AMOUNT' : rule.minQuantity > 1 ? 'QUANTITY' : 'NONE',
    minQuantity: rule.minQuantity > 1 ? String(rule.minQuantity) : '2',
    minAmount: rule.minAmount ? String(rule.minAmount) : '',
    stackable: rule.stackable,
    startDate: rule.startDate ?? '',
    endDate: rule.endDate ?? '',
    active: rule.status !== 'INACTIVE',
  };
}

const number = (text: string): number => (text.trim() === '' ? NaN : Number(text));

/**
 * The request for the form, or the first thing to fix. The backend checks the
 * same and more (that the selections exist and belong to the merchant).
 */
export function discountRequestOf(
  form: DiscountForm,
  t: Translate,
): { ok: true; request: DiscountRequest } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!form.name.trim()) return fail(t('errors.nameRequired'));
  if (form.scope === 'MERCHANT' && !form.merchantId) return fail(t('errors.merchantRequired'));

  const tiered = form.pricing === 'TIERED' ? tiersOf(form, t) : null;
  if (tiered && 'error' in tiered) return fail(tiered.error);
  const first = tiered?.[0];

  const value = first ? first.value : number(form.value);
  if (!(value > 0)) return fail(t('errors.valueRequired'));
  if (form.type === 'PERCENTAGE' && value > 100) return fail(t('errors.percentTooHigh'));
  const cap = form.type === 'FIXED_ORDER' ? NaN : number(form.maxDiscountAmount);
  if (form.maxDiscountAmount.trim() && form.type !== 'FIXED_ORDER' && !(cap > 0)) {
    return fail(t('errors.capRequired'));
  }

  const merchantIds =
    form.scope === 'BANK' && form.merchantMode === 'SELECTED' ? form.merchantIds : null;
  if (merchantIds?.length === 0) return fail(t('errors.selectMerchant'));
  const categoryIds = form.productMode === 'CATEGORIES' ? form.categoryIds : null;
  if (categoryIds?.length === 0) return fail(t('errors.selectCategory'));
  const itemIds = form.productMode === 'ITEMS' ? form.itemIds : null;
  if (itemIds?.length === 0) return fail(t('errors.selectItem'));

  // With tiers, the first tier is the minimum.
  const minQuantity = first
    ? form.tierBasis === 'QUANTITY'
      ? first.from
      : 1
    : form.condition === 'QUANTITY'
      ? number(form.minQuantity)
      : 1;
  if (!Number.isInteger(minQuantity) || minQuantity < 1) {
    return fail(t('errors.minQuantity'));
  }
  const minAmount = first
    ? form.tierBasis === 'AMOUNT'
      ? first.from
      : null
    : form.condition === 'AMOUNT'
      ? number(form.minAmount)
      : null;
  if (minAmount !== null && !(minAmount > 0)) {
    return fail(t('errors.minAmount'));
  }
  if (form.startDate && form.endDate && form.endDate < form.startDate) {
    return fail(t('errors.endBeforeStart'));
  }

  return {
    ok: true,
    request: {
      scope: form.scope,
      merchantId: form.scope === 'MERCHANT' ? form.merchantId : null,
      name: form.name.trim(),
      type: form.type,
      value,
      merchantIds,
      categoryIds,
      itemIds,
      minQuantity,
      minAmount,
      maxDiscountAmount: cap > 0 ? cap : null,
      stackable: form.scope === 'MERCHANT' ? true : form.stackable,
      tierBasis: tiered ? form.tierBasis : null,
      tiers: tiered,
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      status: form.active ? 'ACTIVE' : 'INACTIVE',
    },
  };
}

/**
 * The form's tiers as the request sends them, or the first thing to fix. The
 * same checks as the backend: ascending ranges apart from each other, only the
 * last without an upper limit, whole item counts.
 */
function tiersOf(form: DiscountForm, t: Translate): DiscountTier[] | { error: string } {
  const byQuantity = form.tierBasis === 'QUANTITY';
  if (form.tiers.length === 0) return { error: t('errors.noTiers') };
  if (form.tiers.length > MAX_TIERS) return { error: t('errors.tooManyTiers', { max: MAX_TIERS }) };
  const tiers: DiscountTier[] = [];
  for (const [index, row] of form.tiers.entries()) {
    const n = index + 1;
    const last = index === form.tiers.length - 1;
    const from = number(row.from);
    if (!(from > 0) || (byQuantity && !Number.isInteger(from))) {
      return {
        error: byQuantity ? t('errors.tierFromQuantity', { n }) : t('errors.tierFromAmount', { n }),
      };
    }
    const to = row.to.trim() === '' ? null : number(row.to);
    if (to !== null && (!Number.isFinite(to) || (byQuantity && !Number.isInteger(to)))) {
      return {
        error: byQuantity ? t('errors.tierToQuantity', { n }) : t('errors.tierToAmount', { n }),
      };
    }
    if (to === null && !last) {
      return { error: t('errors.tierOpenEnded', { n }) };
    }
    if (to !== null && to < from) return { error: t('errors.tierToBelowFrom', { n }) };
    const previous = tiers[index - 1];
    if (previous && from <= (previous.to ?? Infinity)) {
      return {
        error: t(byQuantity ? 'errors.tierOverlapQuantity' : 'errors.tierOverlapAmount', {
          n,
          previous: index,
          to: previous.to ?? '',
        }),
      };
    }
    const value = number(row.value);
    if (!(value > 0)) return { error: t('errors.tierValue', { n }) };
    if (form.type === 'PERCENTAGE' && value > 100) {
      return { error: t('errors.tierPercent', { n }) };
    }
    tiers.push({ from, to, value });
  }
  return tiers;
}
