/**
 * Discounts an item page lists (the catalogue item's `offers`): every discount
 * covering the item, with the conditions an order must meet for it. The price
 * shown already includes those one unit qualifies for; quotes give the exact
 * price of a basket.
 */
import type { Translate } from '@/shared/i18n/translate';
export interface ItemOffer {
  id: string;
  name: string;
  /** Who offers it: the bank or the merchant. */
  scope: 'BANK' | 'MERCHANT';
  /** PERCENTAGE, FIXED (off each unit) or FIXED_ORDER (off the qualifying items together). */
  type: string;
  value: number;
  /** Units of qualifying items the order needs (1: none). */
  minQuantity: number;
  /** What the qualifying items must cost together, at regular prices. */
  minAmount: number | null;
  maxDiscountAmount: number | null;
  /**
   * Tiered discounts: what the ranges count (units or amount), and the ranges,
   * both ends included, each with its own value; null for one value.
   */
  tierBasis?: 'QUANTITY' | 'AMOUNT' | null;
  tiers?: Array<{ from: number; to: number | null; value: number }> | null;
}

/**
 * One line to show: an offer, or one range of a tiered offer (its own id;
 * `ruleId` is the discount's, as quotes name it).
 */
export interface OfferLine extends ItemOffer {
  ruleId: string;
  /** A range's upper end: units (maxQuantity) or amount (maxAmount); null for none. */
  maxQuantity: number | null;
  maxAmount: number | null;
}

/** Each offer as its lines: one per range of a tiered offer, one otherwise. */
export function offerLines(offers: readonly ItemOffer[] | null | undefined): OfferLine[] {
  return (offers ?? []).flatMap((offer): OfferLine[] => {
    const plain = { ...offer, ruleId: offer.id, maxQuantity: null, maxAmount: null };
    if (!offer.tiers?.length) return [plain];
    const byAmount = offer.tierBasis === 'AMOUNT';
    return offer.tiers.map((tier, i) => ({
      ...plain,
      id: `${offer.id}#${i}`,
      value: tier.value,
      tiers: null,
      minQuantity: byAmount ? 1 : tier.from,
      minAmount: byAmount ? tier.from : null,
      maxQuantity: byAmount ? null : tier.to,
      maxAmount: byAmount ? tier.to : null,
    }));
  });
}

/** Lines with a condition to meet; the others are already in the item's price. */
export function conditionalOffers(offers: readonly ItemOffer[] | null | undefined): OfferLine[] {
  return offerLines(offers).filter(
    (line) =>
      line.minQuantity > 1 ||
      line.minAmount !== null ||
      line.maxQuantity !== null ||
      line.maxAmount !== null,
  );
}

/** Whether an order of these units and amount (regular prices) falls in the line's range. */
export function inOfferRange(line: OfferLine, units: number, amount: number): boolean {
  return (
    units >= line.minQuantity &&
    (line.maxQuantity === null || units <= line.maxQuantity) &&
    (line.minAmount === null || amount >= line.minAmount - 0.005) &&
    (line.maxAmount === null || amount <= line.maxAmount + 0.005)
  );
}

/** What offers count in a quote's basket: its units, and what they cost at regular prices. */
export function basketOf(
  lines: ReadonlyArray<{ quantity: number; unitPrice: number }> | null | undefined,
): { units: number; amount: number } {
  return (lines ?? []).reduce(
    (basket, line) => ({
      units: basket.units + line.quantity,
      amount: basket.amount + line.quantity * line.unitPrice,
    }),
    { units: 0, amount: 0 },
  );
}

/** Whether the quote applied the line: its discount, and for a range, the one the basket is in. */
export function offerApplied(
  line: OfferLine,
  appliedRuleIds: ReadonlySet<string>,
  basket: { units: number; amount: number },
): boolean {
  if (!appliedRuleIds.has(line.ruleId)) return false;
  return line.id === line.ruleId || inOfferRange(line, basket.units, basket.amount);
}

/** "Buy 3 or more: 10% off", "Buy 2–4: 5% off", "Spend 5,000.00 ETB or more: 500.00 ETB off the order". */
export function offerText(
  offer: ItemOffer | OfferLine,
  money: (amount: number) => string,
  t: Translate,
): string {
  const line: OfferLine =
    'ruleId' in offer ? offer : { ...offer, ruleId: offer.id, maxQuantity: null, maxAmount: null };
  const capped = (text: string) =>
    line.maxDiscountAmount ? t('capped', { text, cap: money(line.maxDiscountAmount) }) : text;
  const what =
    line.type === 'PERCENTAGE'
      ? capped(t('percentOff', { value: line.value }))
      : line.type === 'FIXED'
        ? capped(t('offEach', { amount: money(line.value) }))
        : t('offOrder', { amount: money(line.value) });
  const buy =
    line.maxQuantity !== null
      ? t('buyBetween', { min: line.minQuantity, max: line.maxQuantity })
      : line.minQuantity > 1
        ? t('buyOrMore', { min: line.minQuantity })
        : null;
  const spend =
    line.minAmount !== null
      ? line.maxAmount !== null
        ? t('spendBetween', { min: money(line.minAmount), max: money(line.maxAmount) })
        : t('spendOrMore', { min: money(line.minAmount) })
      : null;
  const when = buy && spend ? t('both', { first: buy, second: spend }) : (buy ?? spend);
  return when ? t('when', { when, what }) : what;
}
