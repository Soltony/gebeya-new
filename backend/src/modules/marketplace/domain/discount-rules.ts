import { parseDayEnd, parseDayStart } from '#modules/gebeya-core/domain/as-of-date.js';

/**
 * Discount rules as the pricing engine reads them (see discount-engine.ts),
 * how stored rows map onto them, and the checks a submitted rule must pass.
 * Pure functions.
 */

/**
 * PERCENTAGE: value % off each qualifying line. FIXED: value off each
 * qualifying unit. FIXED_ORDER: value off the order's qualifying lines
 * together, once.
 */
export const DISCOUNT_TYPES = ['PERCENTAGE', 'FIXED', 'FIXED_ORDER'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

/** Who owns, and funds, a discount. */
export type DiscountScope = 'BANK' | 'MERCHANT';

export const DISCOUNT_STATUSES = ['ACTIVE', 'INACTIVE'] as const;

/**
 * What a tiered discount's ranges count, over the order's qualifying items:
 * QUANTITY their units, AMOUNT what they cost together at regular prices.
 */
export const DISCOUNT_TIER_BASES = ['QUANTITY', 'AMOUNT'] as const;
export type DiscountTierBasis = (typeof DISCOUNT_TIER_BASES)[number];

/**
 * One range of a tiered discount, `from` and `to` both included (`to` null: no
 * upper limit, last tier only), with the value the rule takes off in it.
 */
export interface DiscountTier {
  from: number;
  to: number | null;
  value: number;
}

export const MAX_DISCOUNT_TIERS = 10;

export interface DiscountRule {
  id: string;
  name: string;
  /** A DiscountType; anything else (BUY_X_GET_Y rows of the original application) never applies. */
  type: string;
  value: number;
  /** The owning merchant, or null for the bank. */
  merchantId: string | null;
  /** Bank rules: the merchants the rule reaches; null for every merchant. */
  merchantIds: readonly string[] | null;
  /** Qualifying items: those listed in itemIds or in a category of categoryIds; both null for all. */
  categoryIds: readonly string[] | null;
  itemIds: readonly string[] | null;
  /** Units of qualifying items the order must hold (1: no condition). */
  minQuantity: number;
  /** What the qualifying items must cost together at regular prices. */
  minAmount: number | null;
  /** PERCENTAGE and FIXED: the most the rule takes off one order. */
  maxDiscountAmount: number | null;
  /** Bank rules: also applies to lines that have a merchant discount. */
  stackable: boolean;
  /**
   * Tiered rules: what the ranges count, and the ranges (ascending, apart),
   * each with its own value. The order's range sets the value; outside every
   * range the rule does not apply. Both null for a rule with one value.
   */
  tierBasis: DiscountTierBasis | null;
  tiers: readonly DiscountTier[] | null;
  startDate: Date | null;
  endDate: Date | null;
  status: string;
}

/** The DiscountRule columns read for pricing. */
export interface StoredDiscountRule {
  id: string;
  name: string;
  type: string;
  value: number;
  merchantId: string | null;
  itemId: string | null;
  categoryId: string | null;
  merchantIds: string | null;
  categoryIds: string | null;
  itemIds: string | null;
  minQuantity: number;
  minAmount: number | null;
  maxDiscountAmount: number | null;
  stackable: boolean;
  /** JSON `{ basis, tiers }` (see serializeTiers); null for a rule with one value. */
  tiers: string | null;
  startDate: Date | null;
  endDate: Date | null;
  status: string;
}

export function discountScope(rule: { merchantId: string | null }): DiscountScope {
  return rule.merchantId ? 'MERCHANT' : 'BANK';
}

/** Upper case, with the original application's PERCENT spelled PERCENTAGE. */
export function normalizeDiscountType(type: string | null | undefined): string {
  const upper = String(type ?? '').toUpperCase();
  return upper === 'PERCENT' ? 'PERCENTAGE' : upper;
}

/** A JSON array of ids as stored; null when absent. A malformed value matches nothing. */
export function parseIdList(value: string | null | undefined): string[] | null {
  if (value == null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter((id): id is string => typeof id === 'string');
  } catch {
    // fall through
  }
  return [];
}

function isStoredTier(value: unknown): value is DiscountTier {
  if (!value || typeof value !== 'object') return false;
  const { from, to, value: amount } = value as Record<string, unknown>;
  return (
    typeof from === 'number' &&
    Number.isFinite(from) &&
    (to === null || to === undefined || (typeof to === 'number' && Number.isFinite(to))) &&
    typeof amount === 'number' &&
    Number.isFinite(amount)
  );
}

/**
 * A stored tier list; null when the rule has one value. A malformed list has
 * no tiers, so the rule never applies (it never widens).
 */
export function parseTiers(
  value: string | null | undefined,
): { basis: DiscountTierBasis; tiers: DiscountTier[] } | null {
  if (value == null || value.trim() === '') return null;
  try {
    const parsed: unknown = JSON.parse(value);
    if (parsed && typeof parsed === 'object') {
      const { basis, tiers } = parsed as { basis?: unknown; tiers?: unknown };
      if (
        (DISCOUNT_TIER_BASES as readonly unknown[]).includes(basis) &&
        Array.isArray(tiers) &&
        tiers.every(isStoredTier)
      ) {
        return {
          basis: basis as DiscountTierBasis,
          tiers: tiers.map((t: DiscountTier) => ({
            from: t.from,
            to: t.to ?? null,
            value: t.value,
          })),
        };
      }
    }
  } catch {
    // fall through
  }
  return { basis: 'QUANTITY', tiers: [] };
}

/** The tiers column for a rule: null for a rule with one value. */
export function serializeTiers(
  basis: DiscountTierBasis | null | undefined,
  tiers: readonly DiscountTier[] | null | undefined,
): string | null {
  if (!basis || !tiers?.length) return null;
  return JSON.stringify({
    basis,
    tiers: tiers.map((t) => ({ from: t.from, to: t.to ?? null, value: t.value })),
  });
}

/** A stored row as the engine reads it. Older rows name one item or one category. */
export function toDiscountRule(row: StoredDiscountRule): DiscountRule {
  const legacyItem = row.itemId ? [row.itemId] : null;
  // Older rows with both columns set were matched on the item alone.
  const legacyCategory = !row.itemId && row.categoryId ? [row.categoryId] : null;
  const tiered = parseTiers(row.tiers);
  return {
    id: row.id,
    name: row.name,
    type: normalizeDiscountType(row.type),
    value: Number(row.value) || 0,
    merchantId: row.merchantId,
    merchantIds: row.merchantId ? null : parseIdList(row.merchantIds),
    categoryIds: parseIdList(row.categoryIds) ?? legacyCategory,
    itemIds: parseIdList(row.itemIds) ?? legacyItem,
    minQuantity: Math.max(1, Math.floor(Number(row.minQuantity) || 1)),
    minAmount: positiveOrNull(row.minAmount),
    maxDiscountAmount: positiveOrNull(row.maxDiscountAmount),
    stackable: row.stackable !== false,
    tierBasis: tiered?.basis ?? null,
    tiers: tiered?.tiers ?? null,
    startDate: row.startDate,
    endDate: row.endDate,
    status: String(row.status || '').toUpperCase(),
  };
}

function positiveOrNull(value: number | null | undefined): number | null {
  const n = Number(value);
  return value != null && Number.isFinite(n) && n > 0 ? n : null;
}

/** First instant of the start day; a `yyyy-MM-dd` value is read as that day on this server. */
export function normalizeDiscountStartDate(value: Date | string | null | undefined): Date | null {
  if (typeof value === 'string' && parseDayStart(value)) return parseDayStart(value);
  const date = toValidDate(value);
  if (!date) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

/** Last instant of the end day (the discount runs through it). */
export function normalizeDiscountEndDate(value: Date | string | null | undefined): Date | null {
  if (typeof value === 'string' && parseDayEnd(value)) return parseDayEnd(value);
  const date = toValidDate(value);
  if (!date) return null;
  date.setHours(23, 59, 59, 999);
  return date;
}

function toValidDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export type DiscountState = 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' | 'INACTIVE';

/** Where a rule stands at `now`: only ACTIVE rules are applied. */
export function discountState(
  rule: Pick<DiscountRule, 'status' | 'startDate' | 'endDate'>,
  now: Date,
): DiscountState {
  if (String(rule.status).toUpperCase() !== 'ACTIVE') return 'INACTIVE';
  const start = normalizeDiscountStartDate(rule.startDate);
  if (start && start.getTime() > now.getTime()) return 'SCHEDULED';
  const end = normalizeDiscountEndDate(rule.endDate);
  if (end && end.getTime() < now.getTime()) return 'EXPIRED';
  return 'ACTIVE';
}

/** A rule as submitted for approval (created or updated). */
export interface DiscountInput {
  name: string;
  type: DiscountType;
  value: number;
  merchantIds: string[] | null;
  categoryIds: string[] | null;
  itemIds: string[] | null;
  minQuantity: number;
  minAmount: number | null;
  maxDiscountAmount: number | null;
  stackable: boolean;
  /**
   * Tiered rules: what the ranges count and the ranges; null for one value.
   * With tiers, `value` and the minimum are the first tier's.
   */
  tierBasis: DiscountTierBasis | null;
  tiers: DiscountTier[] | null;
  /** `yyyy-MM-dd`, or null for no limit. */
  startDate: string | null;
  endDate: string | null;
  status: (typeof DISCOUNT_STATUSES)[number];
}

export type DiscountInputResult = { ok: true; value: DiscountInput } | { ok: false; error: string };

const MAX_NAME_LENGTH = 100;
const MAX_TARGETS = 500;

/**
 * Checks the fields of a submitted rule, for its owner: merchant rules have no
 * merchant list and always stack. Whether the ids exist, and belong to the
 * merchant, is checked against the database by the caller.
 */
export function parseDiscountInput(body: unknown, scope: DiscountScope): DiscountInputResult {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;

  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  if (!name) return fail('Give the discount a name; customers see it.');
  if (name.length > MAX_NAME_LENGTH) {
    return fail(`The name can have at most ${MAX_NAME_LENGTH} characters.`);
  }

  const type = normalizeDiscountType(input['type'] as string);
  if (!(DISCOUNT_TYPES as readonly string[]).includes(type)) {
    return fail('Choose a percentage, an amount off each item, or an amount off the order.');
  }

  const tiered = parseTierInput(input['tierBasis'], input['tiers'], type as DiscountType);
  if ('error' in tiered) return fail(tiered.error);
  const firstTier = tiered.tiers?.[0] ?? null;

  const value = firstTier ? firstTier.value : toNumber(input['value']);
  if (value === null || value <= 0) return fail('The discount must be more than 0.');
  if (type === 'PERCENTAGE' && value > 100) return fail('A percentage cannot be more than 100.');

  const lists: Record<'merchantIds' | 'categoryIds' | 'itemIds', string[] | null> = {
    merchantIds: null,
    categoryIds: null,
    itemIds: null,
  };
  for (const key of ['merchantIds', 'categoryIds', 'itemIds'] as const) {
    const raw = input[key];
    if (raw == null) continue;
    if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string' || !id)) {
      return fail('The selected merchants, categories or items are not valid.');
    }
    const ids = [...new Set(raw as string[])];
    if (ids.length === 0) return fail(EMPTY_SELECTION[key]);
    if (ids.length > MAX_TARGETS) return fail(`Select at most ${MAX_TARGETS} at a time.`);
    lists[key] = ids;
  }
  if (scope === 'MERCHANT' && lists.merchantIds) {
    return fail('A merchant discount applies to its own products only.');
  }

  // With tiers, the first tier is the minimum.
  const minQuantity = firstTier
    ? tiered.basis === 'QUANTITY'
      ? firstTier.from
      : 1
    : input['minQuantity'] == null
      ? 1
      : toNumber(input['minQuantity']);
  if (minQuantity === null || !Number.isInteger(minQuantity) || minQuantity < 1) {
    return fail('The minimum quantity must be a whole number of 1 or more.');
  }

  const minAmount = firstTier
    ? tiered.basis === 'AMOUNT'
      ? firstTier.from
      : null
    : toOptionalNumber(input['minAmount']);
  if (minAmount === undefined || (minAmount !== null && minAmount <= 0)) {
    return fail('The minimum purchase amount must be more than 0.');
  }

  let maxDiscountAmount = toOptionalNumber(input['maxDiscountAmount']);
  if (maxDiscountAmount === undefined || (maxDiscountAmount !== null && maxDiscountAmount <= 0)) {
    return fail('The most a discount takes off must be more than 0.');
  }
  // An amount off the order is its own limit.
  if (type === 'FIXED_ORDER') maxDiscountAmount = null;

  const startDate = toDay(input['startDate']);
  const endDate = toDay(input['endDate']);
  if (startDate === undefined || endDate === undefined) return fail('Enter dates as YYYY-MM-DD.');
  if (startDate && endDate && endDate < startDate) {
    return fail('The end date cannot be before the start date.');
  }

  const rawStatus = input['status'];
  const status =
    rawStatus == null ? 'ACTIVE' : typeof rawStatus === 'string' ? rawStatus.toUpperCase() : '';
  if (status !== 'ACTIVE' && status !== 'INACTIVE')
    return fail('The status must be ACTIVE or INACTIVE.');

  return {
    ok: true,
    value: {
      name,
      type: type as DiscountType,
      value,
      ...lists,
      minQuantity,
      minAmount,
      maxDiscountAmount,
      stackable: scope === 'MERCHANT' ? true : input['stackable'] !== false,
      tierBasis: tiered.basis,
      tiers: tiered.tiers,
      startDate,
      endDate,
      status,
    },
  };
}

const TIER_UNITS: Record<DiscountTierBasis, string> = { QUANTITY: 'items', AMOUNT: 'ETB' };

/**
 * The submitted tiers, checked: absent (null) for a rule with one value;
 * otherwise 1 to MAX_DISCOUNT_TIERS ranges, ascending and apart, only the last
 * without an upper limit. Item counts are whole numbers; amounts are kept to
 * the cent.
 */
function parseTierInput(
  rawBasis: unknown,
  rawTiers: unknown,
  type: DiscountType,
):
  | { basis: DiscountTierBasis; tiers: DiscountTier[] }
  | { basis: null; tiers: null }
  | { error: string } {
  if (rawTiers == null) return { basis: null, tiers: null };
  const basis = typeof rawBasis === 'string' ? rawBasis.toUpperCase() : '';
  if (!(DISCOUNT_TIER_BASES as readonly string[]).includes(basis)) {
    return { error: 'Choose what the tiers count: the number of items or the amount spent.' };
  }
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return { error: 'Add at least one tier.' };
  }
  if (rawTiers.length > MAX_DISCOUNT_TIERS) {
    return { error: `A discount can have at most ${MAX_DISCOUNT_TIERS} tiers.` };
  }

  const byQuantity = basis === 'QUANTITY';
  const unit = TIER_UNITS[basis as DiscountTierBasis];
  const tiers: DiscountTier[] = [];
  for (const [index, raw] of rawTiers.entries()) {
    const label = `Tier ${index + 1}`;
    const row = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
    const last = index === rawTiers.length - 1;

    const from = toNumber(row['from']);
    if (from === null || from <= 0 || (byQuantity && !Number.isInteger(from))) {
      return {
        error: byQuantity
          ? `${label}: "From" must be a whole number of items, 1 or more.`
          : `${label}: "From" must be an amount more than 0.`,
      };
    }
    const to = toOptionalNumber(row['to']);
    if (to === undefined || (to !== null && byQuantity && !Number.isInteger(to))) {
      return {
        error: byQuantity
          ? `${label}: "To" must be a whole number of items.`
          : `${label}: "To" must be an amount.`,
      };
    }
    if (to === null && !last) {
      return { error: `${label}: only the last tier can be without an upper limit.` };
    }
    if (to !== null && to < from) {
      return { error: `${label}: "To" cannot be less than "From".` };
    }
    const previous = tiers[index - 1];
    if (previous && from <= (previous.to ?? Infinity)) {
      return {
        error: `${label} overlaps tier ${index}: it must start above ${previous.to} ${unit}.`,
      };
    }

    const value = toNumber(row['value']);
    if (value === null || value <= 0) {
      return { error: `${label}: the discount must be more than 0.` };
    }
    if (type === 'PERCENTAGE' && value > 100) {
      return { error: `${label}: a percentage cannot be more than 100.` };
    }

    const cents = (n: number) => Math.round(n * 100) / 100;
    tiers.push({
      from: byQuantity ? from : cents(from),
      to: to === null ? null : byQuantity ? to : cents(to),
      value: cents(value),
    });
  }
  return { basis: basis as DiscountTierBasis, tiers };
}

const EMPTY_SELECTION = {
  merchantIds: 'Select at least one merchant, or apply the discount to every merchant.',
  categoryIds: 'Select at least one category, or apply the discount to every product.',
  itemIds: 'Select at least one item, or apply the discount to every product.',
};

function fail(error: string): DiscountInputResult {
  return { ok: false, error };
}

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n =
    typeof value === 'number' ? value : typeof value === 'string' ? Number(value.trim()) : NaN;
  return Number.isFinite(n) ? n : null;
}

/** null for "not set"; undefined when the value is not a number. */
function toOptionalNumber(value: unknown): number | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  return toNumber(value) ?? undefined;
}

/**
 * A `yyyy-MM-dd` day; null when empty, undefined when malformed. Not an ISO
 * date-time: its first ten characters are the UTC day, which can be the day
 * before the local one.
 */
function toDay(value: unknown): string | null | undefined {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const day = value.trim();
  return parseDayStart(day) ? day : undefined;
}
