import {
  discountScope,
  discountState,
  type DiscountRule,
  type DiscountScope,
  type DiscountTier,
  type DiscountTierBasis,
} from './discount-rules.js';

/**
 * How discounts are applied to an order. Pure functions; every channel (the
 * super-app shop, Telegram, the web shop) prices through here, for the
 * catalogue, quotes and orders alike.
 *
 * Reach. A merchant rule reaches that merchant's products only; a bank rule
 * every merchant's, or those of the merchants it lists. Within that, it covers
 * all products, or the listed items and the items of the listed categories.
 *
 * Conditions. minQuantity and minAmount are counted over the order's lines the
 * rule covers, at regular prices: their units, and their quantity × unit price.
 * A tiered rule counts the same way (units or amount, as it says), and the
 * range the order falls in sets its value; outside every range it does not apply.
 *
 * Overlaps are settled in a fixed order:
 *  1. Merchant discounts, on regular prices. A line gets at most one: the rule
 *     saving the customer the most is applied to all its lines first, then the
 *     next best to the lines still free, and so on.
 *  2. Bank discounts, the same way, on what the lines cost after step 1. A
 *     bank rule that is not stackable leaves out lines with a merchant discount.
 *  3. No line goes below zero.
 *
 * Amounts are worked out in cents, so line discounts always add up exactly.
 */

/** One order line as priced before discounts. */
export interface PricingLine {
  itemId: string;
  merchantId: string;
  categoryId: string | null;
  quantity: number;
  /** One unit at its regular price (variant and options included). */
  unitPrice: number;
}

/** A discount taken off one line. */
export interface AppliedDiscount {
  ruleId: string;
  scope: DiscountScope;
  name: string;
  type: string;
  value: number;
  amount: number;
}

export interface DiscountedLine {
  /** quantity × unitPrice, rounded to cents. */
  subtotal: number;
  discount: number;
  /** subtotal − discount. */
  total: number;
  discounts: AppliedDiscount[];
}

export interface DiscountedOrder {
  lines: DiscountedLine[];
  subtotal: number;
  discount: number;
  total: number;
}

const LEVELS: readonly DiscountScope[] = ['MERCHANT', 'BANK'];

const toCents = (amount: number): number => Math.round(amount * 100);
const fromCents = (cents: number): number => cents / 100;
const sum = (values: readonly number[]): number => values.reduce((a, b) => a + b, 0);

/** Whether the rule reaches and covers the line (dates and conditions aside). */
export function ruleCoversLine(
  rule: DiscountRule,
  line: Pick<PricingLine, 'itemId' | 'merchantId' | 'categoryId'>,
): boolean {
  if (rule.merchantId) {
    if (line.merchantId !== rule.merchantId) return false;
  } else if (rule.merchantIds && !rule.merchantIds.includes(line.merchantId)) {
    return false;
  }
  if (!rule.itemIds && !rule.categoryIds) return true;
  return (
    (rule.itemIds?.includes(line.itemId) ?? false) ||
    (line.categoryId !== null && (rule.categoryIds?.includes(line.categoryId) ?? false))
  );
}

/**
 * Splits `total` cents over the weights in proportion, largest remainders
 * first, so the parts add up to `total` exactly and none exceeds its weight
 * while `total` does not exceed their sum.
 */
export function allocateCents(total: number, weights: readonly number[]): number[] {
  const weightSum = sum(weights);
  if (total <= 0 || weightSum <= 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / weightSum);
  const parts = exact.map(Math.floor);
  const byRemainder = exact
    .map((value, index) => ({ index, remainder: value - Math.floor(value) }))
    .sort((a, b) => b.remainder - a.remainder || a.index - b.index);
  const shortfall = total - sum(parts);
  for (let k = 0; k < shortfall; k++) parts[byRemainder[k]!.index]!++;
  return parts;
}

/**
 * The tier of a tiered rule an order falls in, given the units and the amount
 * (cents, at regular prices) of the lines the rule covers; null outside every tier.
 */
export function tierOf(
  rule: Pick<DiscountRule, 'tierBasis' | 'tiers'>,
  units: number,
  amountCents: number,
): DiscountTier | null {
  if (!rule.tiers) return null;
  if (rule.tierBasis === 'AMOUNT') {
    return (
      rule.tiers.find(
        (t) => amountCents >= toCents(t.from) && (t.to === null || amountCents <= toCents(t.to)),
      ) ?? null
    );
  }
  return rule.tiers.find((t) => units >= t.from && (t.to === null || units <= t.to)) ?? null;
}

/**
 * The rule as it applies to lines with these units and amount (cents): with
 * the value of its tier, or null when its conditions are not met.
 */
function qualifying(rule: DiscountRule, units: number, amountCents: number): DiscountRule | null {
  if (rule.tiers) {
    const tier = tierOf(rule, units, amountCents);
    return tier ? { ...rule, value: tier.value } : null;
  }
  const met =
    units >= rule.minQuantity &&
    (rule.minAmount === null || amountCents >= toCents(rule.minAmount));
  return met ? rule : null;
}

/** Cents the rule takes off each of `lines` (indexes), given what each line still costs. */
function ruleAmounts(
  rule: DiscountRule,
  lines: readonly number[],
  quantities: readonly number[],
  remaining: readonly number[],
): number[] {
  const left = lines.map((i) => remaining[i]!);
  let amounts: number[];
  switch (rule.type) {
    case 'PERCENTAGE': {
      const percent = Math.min(100, Math.max(0, rule.value));
      amounts = left.map((cents) => Math.round((cents * percent) / 100));
      break;
    }
    case 'FIXED':
      amounts = lines.map((i, k) => Math.min(toCents(rule.value) * quantities[i]!, left[k]!));
      break;
    case 'FIXED_ORDER':
      return allocateCents(Math.min(toCents(rule.value), sum(left)), left);
    default:
      return lines.map(() => 0);
  }
  const cap = rule.maxDiscountAmount === null ? null : toCents(rule.maxDiscountAmount);
  return cap !== null && sum(amounts) > cap ? allocateCents(cap, amounts) : amounts;
}

/** Applies the rules that are live at `now` to the lines (see the file comment). */
export function applyDiscounts(
  lines: readonly PricingLine[],
  rules: readonly DiscountRule[],
  now: Date,
): DiscountedOrder {
  const quantities = lines.map((line) => Math.max(0, Math.floor(line.quantity)));
  const subtotals = lines.map((line, i) => Math.max(0, toCents(line.unitPrice * quantities[i]!)));
  const remaining = [...subtotals];
  const applied: AppliedDiscount[][] = lines.map(() => []);
  const live = rules.filter((rule) => discountState(rule, now) === 'ACTIVE');

  for (const level of LEVELS) {
    const merchantDiscounted = new Set(
      applied.flatMap((list, i) => (list.some((d) => d.scope === 'MERCHANT') ? [i] : [])),
    );
    // Each rule that qualifies, with the lines it covers; a tiered rule with its tier's value.
    let candidates = live
      .filter((rule) => discountScope(rule) === level)
      .flatMap((rule) => {
        const covered = lines.flatMap((line, i) =>
          ruleCoversLine(rule, line) &&
          !(level === 'BANK' && !rule.stackable && merchantDiscounted.has(i))
            ? [i]
            : [],
        );
        if (covered.length === 0) return [];
        const units = sum(covered.map((i) => quantities[i]!));
        const amount = sum(covered.map((i) => subtotals[i]!));
        const applies = qualifying(rule, units, amount);
        return applies ? [{ rule: applies, lines: covered }] : [];
      });

    const taken = new Set<number>();
    while (candidates.length > 0) {
      let best: { rule: DiscountRule; free: number[]; amounts: number[]; total: number } | null =
        null;
      for (const { rule, lines: covered } of candidates) {
        const free = covered.filter((i) => !taken.has(i) && remaining[i]! > 0);
        const amounts = ruleAmounts(rule, free, quantities, remaining);
        const total = sum(amounts);
        if (
          total > 0 &&
          (!best || total > best.total || (total === best.total && rule.id < best.rule.id))
        ) {
          best = { rule, free, amounts, total };
        }
      }
      if (!best) break;

      best.free.forEach((i, k) => {
        taken.add(i);
        const amount = best.amounts[k]!;
        if (amount <= 0) return;
        remaining[i] = remaining[i]! - amount;
        applied[i]!.push({
          ruleId: best.rule.id,
          scope: level,
          name: best.rule.name,
          type: best.rule.type,
          value: best.rule.value,
          amount: fromCents(amount),
        });
      });
      const chosen = best.rule;
      candidates = candidates.filter((c) => c.rule !== chosen);
    }
  }

  const discounted = lines.map((_, i) => ({
    subtotal: fromCents(subtotals[i]!),
    discount: fromCents(subtotals[i]! - remaining[i]!),
    total: fromCents(remaining[i]!),
    discounts: applied[i]!,
  }));
  return {
    lines: discounted,
    subtotal: fromCents(sum(subtotals)),
    discount: fromCents(sum(subtotals) - sum(remaining)),
    total: fromCents(sum(remaining)),
  };
}

/**
 * The catalogue's view of a discount on one unit: PERCENTAGE when a single
 * percentage applies in full, otherwise FIXED with the amount taken off (the
 * names joined when a merchant and a bank discount both apply).
 */
export interface UnitDiscount {
  type: 'PERCENTAGE' | 'FIXED';
  value: number;
  name: string;
}

/** What one unit at `unitPrice` costs with the discounts live at `now`, or null without one. */
export function unitDiscount(
  item: Pick<PricingLine, 'itemId' | 'merchantId' | 'categoryId'>,
  unitPrice: number,
  rules: readonly DiscountRule[],
  now: Date,
): { discountedPrice: number; bestDiscount: UnitDiscount } | null {
  const line = applyDiscounts([{ ...item, quantity: 1, unitPrice }], rules, now).lines[0]!;
  if (line.discount <= 0) return null;
  const [only] = line.discounts;
  const fullPercentage =
    line.discounts.length === 1 &&
    only!.type === 'PERCENTAGE' &&
    Math.abs(only!.amount - (line.subtotal * only!.value) / 100) < 0.01;
  return {
    discountedPrice: line.total,
    bestDiscount: fullPercentage
      ? { type: 'PERCENTAGE', value: only!.value, name: only!.name }
      : {
          type: 'FIXED',
          value: line.discount,
          name: line.discounts.map((d) => d.name).join(' + '),
        },
  };
}

/** A discount an item page lists, with the conditions a customer must meet. */
export interface DiscountOffer {
  id: string;
  name: string;
  scope: DiscountScope;
  type: string;
  value: number;
  minQuantity: number;
  minAmount: number | null;
  maxDiscountAmount: number | null;
  /** Tiered rules: what the ranges count, and the ranges with their values; null otherwise. */
  tierBasis: DiscountTierBasis | null;
  tiers: DiscountTier[] | null;
}

/** Rules live at `now` that cover the item, whatever their conditions: merchant ones first. */
export function offersFor(
  item: Pick<PricingLine, 'itemId' | 'merchantId' | 'categoryId'>,
  rules: readonly DiscountRule[],
  now: Date,
): DiscountOffer[] {
  return rules
    .filter((rule) => discountState(rule, now) === 'ACTIVE' && ruleCoversLine(rule, item))
    .sort(
      (a, b) =>
        (discountScope(a) === 'MERCHANT' ? 0 : 1) - (discountScope(b) === 'MERCHANT' ? 0 : 1) ||
        a.name.localeCompare(b.name),
    )
    .map((rule) => ({
      id: rule.id,
      name: rule.name,
      scope: discountScope(rule),
      type: rule.type,
      value: rule.value,
      minQuantity: rule.minQuantity,
      minAmount: rule.minAmount,
      maxDiscountAmount: rule.maxDiscountAmount,
      tierBasis: rule.tiers ? rule.tierBasis : null,
      tiers: rule.tiers ? rule.tiers.map((t) => ({ ...t })) : null,
    }));
}
