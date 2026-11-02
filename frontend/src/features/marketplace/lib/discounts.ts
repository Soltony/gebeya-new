import type {
  DiscountOptions,
  DiscountRequest,
  DiscountRule,
  DiscountScope,
  DiscountState,
  DiscountType,
} from '../types';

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

export const DISCOUNT_TYPE_LABELS: Record<DiscountType, string> = {
  PERCENTAGE: 'Percentage off each item',
  FIXED: 'Amount off each item',
  FIXED_ORDER: 'Amount off the order',
};

export const STATE_LABELS: Record<DiscountState, string> = {
  ACTIVE: 'Active',
  SCHEDULED: 'Scheduled',
  EXPIRED: 'Ended',
  INACTIVE: 'Paused',
};

export const STATE_STYLES: Record<DiscountState, string> = {
  ACTIVE: 'border-emerald-300 bg-emerald-50 text-emerald-700',
  SCHEDULED: 'border-blue-300 bg-blue-50 text-blue-700',
  EXPIRED: 'border-slate-300 bg-slate-50 text-slate-600',
  INACTIVE: 'border-amber-300 bg-amber-50 text-amber-800',
};

/** "10% off (up to 500.00 ETB)", "100.00 ETB off each item", "500.00 ETB off the order". */
export function describeValue(
  rule: Pick<DiscountRule, 'type' | 'value' | 'maxDiscountAmount'>,
): string {
  const cap = rule.maxDiscountAmount ? ` (up to ${formatEtb(rule.maxDiscountAmount)})` : '';
  switch (rule.type) {
    case 'PERCENTAGE':
      return `${rule.value}% off${cap}`;
    case 'FIXED':
      return `${formatEtb(rule.value)} off each item${cap}`;
    case 'FIXED_ORDER':
      return `${formatEtb(rule.value)} off the order`;
    default:
      return 'Buy X get Y (not applied)';
  }
}

/** The order's condition, counted over the items the discount covers. */
export function describeCondition(rule: Pick<DiscountRule, 'minQuantity' | 'minAmount'>): string {
  const parts: string[] = [];
  if (rule.minQuantity > 1) parts.push(`${rule.minQuantity} or more items`);
  if (rule.minAmount) parts.push(`${formatEtb(rule.minAmount)} or more`);
  return parts.length ? `Order of ${parts.join(' and ')}` : 'No minimum';
}

function names(ids: readonly string[], list: ReadonlyArray<{ id: string; name: string }>): string {
  const byId = new Map(list.map((entry) => [entry.id, entry.name]));
  const shown = ids.slice(0, 3).map((id) => byId.get(id) ?? 'Removed');
  return ids.length > 3 ? `${shown.join(', ')} +${ids.length - 3}` : shown.join(', ');
}

/** Which products: every one, or the listed categories and items. */
export function describeProducts(
  rule: Pick<DiscountRule, 'categoryIds' | 'itemIds'>,
  options: Pick<DiscountOptions, 'categories' | 'items'>,
): string {
  if (!rule.categoryIds && !rule.itemIds) return 'All products';
  const parts: string[] = [];
  if (rule.categoryIds) parts.push(`Categories: ${names(rule.categoryIds, options.categories)}`);
  if (rule.itemIds) parts.push(`Items: ${names(rule.itemIds, options.items)}`);
  return parts.join(' · ');
}

/** Whose products: the owning merchant's, or the merchants a bank discount reaches. */
export function describeMerchants(
  rule: Pick<DiscountRule, 'scope' | 'merchant' | 'merchantIds'>,
  options: Pick<DiscountOptions, 'merchants'>,
): string {
  if (rule.scope === 'MERCHANT') return rule.merchant?.name ?? 'Merchant';
  if (!rule.merchantIds) return 'Every merchant';
  return names(rule.merchantIds, options.merchants);
}

export function describeSchedule(rule: Pick<DiscountRule, 'startDate' | 'endDate'>): string {
  if (rule.startDate && rule.endDate) return `${rule.startDate} to ${rule.endDate}`;
  if (rule.startDate) return `From ${rule.startDate}`;
  if (rule.endDate) return `Until ${rule.endDate}`;
  return 'No end date';
}

/** What the form edits; inputs hold text until saved. */
export interface DiscountForm {
  scope: DiscountScope;
  /** Merchant discounts: the owner. */
  merchantId: string;
  name: string;
  type: DiscountType;
  value: string;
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
    value: '',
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
  return {
    scope: rule.scope,
    merchantId: rule.merchantId ?? '',
    name: rule.name,
    // Buy X get Y rules must be given a type that is applied.
    type: isDiscountType(rule.type) ? rule.type : 'PERCENTAGE',
    value: isDiscountType(rule.type) ? String(rule.value) : '',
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
): { ok: true; request: DiscountRequest } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  if (!form.name.trim()) return fail('Give the discount a name; customers see it.');
  if (form.scope === 'MERCHANT' && !form.merchantId) return fail('Choose the merchant.');

  const value = number(form.value);
  if (!(value > 0)) return fail('The discount must be more than 0.');
  if (form.type === 'PERCENTAGE' && value > 100)
    return fail('A percentage cannot be more than 100.');
  const cap = form.type === 'FIXED_ORDER' ? NaN : number(form.maxDiscountAmount);
  if (form.maxDiscountAmount.trim() && form.type !== 'FIXED_ORDER' && !(cap > 0)) {
    return fail('The most a discount takes off must be more than 0.');
  }

  const merchantIds =
    form.scope === 'BANK' && form.merchantMode === 'SELECTED' ? form.merchantIds : null;
  if (merchantIds?.length === 0) return fail('Select at least one merchant.');
  const categoryIds = form.productMode === 'CATEGORIES' ? form.categoryIds : null;
  if (categoryIds?.length === 0) return fail('Select at least one category.');
  const itemIds = form.productMode === 'ITEMS' ? form.itemIds : null;
  if (itemIds?.length === 0) return fail('Select at least one item.');

  const minQuantity = form.condition === 'QUANTITY' ? number(form.minQuantity) : 1;
  if (!Number.isInteger(minQuantity) || minQuantity < 1) {
    return fail('The minimum quantity must be a whole number of 1 or more.');
  }
  const minAmount = form.condition === 'AMOUNT' ? number(form.minAmount) : null;
  if (minAmount !== null && !(minAmount > 0)) {
    return fail('The minimum purchase amount must be more than 0.');
  }
  if (form.startDate && form.endDate && form.endDate < form.startDate) {
    return fail('The end date cannot be before the start date.');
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
      startDate: form.startDate || null,
      endDate: form.endDate || null,
      status: form.active ? 'ACTIVE' : 'INACTIVE',
    },
  };
}
